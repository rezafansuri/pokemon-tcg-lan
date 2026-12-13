const fs = require('fs');
const path = require('path');
const https = require('https');

const IMG_DIR = path.join(__dirname, 'www', 'img', 'cards');
const OUT_JSON = path.join(__dirname, 'www', 'cards.json');

if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });

// Set resmi era Scarlet & Violet di TCGdex (sv01, sv02, sv03, sv03.5)
const TARGET_SETS = ['sv01', 'sv02', 'sv03', 'sv03.5'];

function fetchJson(url, retries = 3) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, res => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        if (res.statusCode !== 200) {
          if (retries > 0) {
            return setTimeout(() => resolve(fetchJson(url, retries - 1)), 1500);
          }
          return reject(new Error(`HTTP ${res.statusCode} untuk ${url}`));
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    }).on('error', err => {
      if (retries > 0) setTimeout(() => resolve(fetchJson(url, retries - 1)), 1500);
      else reject(err);
    });
  });
}

function downloadImage(url, dest) {
  return new Promise((resolve) => {
    if (!url || fs.existsSync(dest)) return resolve();
    const file = fs.createWriteStream(dest);
    https.get(url, res => {
      if (res.statusCode !== 200) {
        file.close();
        fs.unlink(dest, () => {});
        return resolve();
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', () => {
      fs.unlink(dest, () => {});
      resolve();
    });
  });
}

const TYPE_MAP = {
  Fire: 'Api', Water: 'Air', Grass: 'Daun', Lightning: 'Listrik',
  Psychic: 'Psychic', Fighting: 'Petarung', Darkness: 'Kegelapan',
  Metal: 'Logam', Dragon: 'Naga', Colorless: 'Bening'
};

async function run() {
  const allCards = [];

  for (const setId of TARGET_SETS) {
    console.log(`Mengambil daftar kartu set ${setId.toUpperCase()}...`);
    const setData = await fetchJson(`https://api.tcgdex.net/v2/en/sets/${setId}`);
    const cardsList = setData.cards || [];
    console.log(`Ditemukan ${cardsList.length} kartu di ${setId.toUpperCase()}. Mengunduh detail & gambar...`);

    for (let i = 0; i < cardsList.length; i++) {
      const brief = cardsList[i];
      try {
        const c = await fetchJson(`https://api.tcgdex.net/v2/en/cards/${brief.id}`);
        const localFile = `${c.id.replace(/[^a-zA-Z0-9-]/g, '_')}.png`;
        const localPath = path.join(IMG_DIR, localFile);

        // Unduh ilustrasi kartu resolusi standar (.png)
        if (c.image) {
          await downloadImage(`${c.image}/low.png`, localPath);
        }

        const supertype = c.category === 'Pokemon' ? 'Pokémon' : (c.category === 'Energy' ? 'Energi' : 'Trainer');
        const subtype = c.stage === 'Stage2' ? 'Stage 2'
                      : c.stage === 'Stage1' ? 'Stage 1'
                      : c.trainerType === 'Supporter' ? 'Supporter'
                      : c.trainerType === 'Stadium' ? 'Stadium'
                      : c.trainerType === 'Tool' ? 'Tool'
                      : c.trainerType === 'Item' ? 'Item'
                      : 'Basic';

        allCards.push({
          id: c.id,
          set: setId.toUpperCase(),
          name: c.name,
          supertype,
          subtype,
          isEx: c.name.endsWith(' ex') || c.suffix === 'EX',
          isAceSpec: c.rarity === 'ACE SPEC Rare',
          evolvesFrom: c.evolveFrom || null,
          type: c.types ? TYPE_MAP[c.types[0]] || 'Bening' : null,
          energyType: supertype === 'Energi' ? (TYPE_MAP[c.name.replace('Basic ', '').replace(' Energy', '')] || 'Bening') : null,
          hp: c.hp || null,
          weakness: c.weaknesses?.[0] ? TYPE_MAP[c.weaknesses[0].type] : null,
          resistance: c.resistances?.[0] ? TYPE_MAP[c.resistances[0].type] : null,
          retreatCost: c.retreat || 0,
          attacks: (c.attacks || []).map(a => ({
            name: a.name,
            cost: (a.cost || []).map(t => TYPE_MAP[t] || 'Bening'),
            damage: parseInt(a.damage, 10) || 0,
            text: a.effect || ''
          })),
          desc: c.effect || '',
          image: `img/cards/${localFile}`
        });

        if ((i + 1) % 25 === 0 || i === cardsList.length - 1) {
          process.stdout.write(`\rProgress ${setId.toUpperCase()}: ${i + 1}/${cardsList.length} kartu`);
        }
      } catch (e) {
        // Lewati jika satu kartu gagal tanpa menghentikan seluruh proses
      }
    }
    console.log('');
  }

  fs.writeFileSync(OUT_JSON, JSON.stringify(allCards, null, 2));
  console.log(`\nSelesai! Total ${allCards.length} kartu & ilustrasi lokal tersimpan di www/cards.json.`);
}

run();