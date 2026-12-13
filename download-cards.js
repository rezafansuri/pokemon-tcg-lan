const fs = require('fs');
const path = require('path');
const https = require('https');

const IMG_DIR = path.join(__dirname, 'www', 'img', 'cards');
const OUT_JSON = path.join(__dirname, 'www', 'cards.json');

if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });

// Bahasa target: 'id' = Bahasa Indonesia, 'en' = Bahasa Inggris
// Ubah menjadi ['id'] jika hanya ingin kartu Bahasa Indonesia, atau ['id', 'en'] untuk keduanya
const LANGUAGES = ['id'];
const TARGET_SETS = ['sv01', 'sv02', 'sv03', 'sv03.5', 'sv04', 'sv05'];

function fetchJson(url, retries = 3) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, res => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        if (res.statusCode !== 200) {
          if (retries > 0) return setTimeout(() => resolve(fetchJson(url, retries - 1)), 1200);
          return reject(new Error(`HTTP ${res.statusCode} untuk ${url}`));
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    }).on('error', err => {
      if (retries > 0) setTimeout(() => resolve(fetchJson(url, retries - 1)), 1200);
      else reject(err);
    });
  });
}

function downloadImage(url, dest) {
  return new Promise((resolve) => {
    if (!url || fs.existsSync(dest)) return resolve(true);
    const file = fs.createWriteStream(dest);
    https.get(url, res => {
      if (res.statusCode !== 200) {
        file.close();
        fs.unlink(dest, () => {});
        return resolve(false);
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(true); });
    }).on('error', () => {
      fs.unlink(dest, () => {});
      resolve(false);
    });
  });
}

// Mapping Tipe Elemen dari API (Inggris & Indonesia) ke standar internal game
const TYPE_MAP = {
  Fire: 'Api', Api: 'Api',
  Water: 'Air', Air: 'Air',
  Grass: 'Daun', Daun: 'Daun',
  Lightning: 'Listrik', Listrik: 'Listrik',
  Psychic: 'Psychic', Psikis: 'Psychic',
  Fighting: 'Petarung', Petarung: 'Petarung',
  Darkness: 'Kegelapan', Kegelapan: 'Kegelapan',
  Metal: 'Logam', Logam: 'Logam',
  Dragon: 'Naga', Naga: 'Naga',
  Colorless: 'Bening', Bening: 'Bening'
};

function detectEnergyType(name) {
  const n = name.toLowerCase();
  if (n.includes('api') || n.includes('fire')) return 'Api';
  if (n.includes('air') || n.includes('water')) return 'Air';
  if (n.includes('daun') || n.includes('grass')) return 'Daun';
  if (n.includes('listrik') || n.includes('lightning')) return 'Listrik';
  if (n.includes('psychic') || n.includes('psikis')) return 'Psychic';
  if (n.includes('petarung') || n.includes('fighting')) return 'Petarung';
  if (n.includes('kegelapan') || n.includes('darkness')) return 'Kegelapan';
  if (n.includes('logam') || n.includes('metal')) return 'Logam';
  return 'Bening';
}

async function run() {
  const allCards = [];

  for (const lang of LANGUAGES) {
    console.log(`\n=== MENGUNDUH KARTU BAHASA: ${lang.toUpperCase()} ===`);
    for (const setId of TARGET_SETS) {
      try {
        console.log(`Mengecek set ${setId.toUpperCase()} (${lang})...`);
        const setData = await fetchJson(`https://api.tcgdex.net/v2/${lang}/sets/${setId}`);
        const cardsList = setData.cards || [];
        if (cardsList.length === 0) continue;

        console.log(`Ditemukan ${cardsList.length} kartu di ${setId.toUpperCase()}. Mengunduh detail & gambar...`);

        for (let i = 0; i < cardsList.length; i++) {
          const brief = cardsList[i];
          try {
            const c = await fetchJson(`https://api.tcgdex.net/v2/${lang}/cards/${brief.id}`);
            const safeId = `${lang}_${c.id.replace(/[^a-zA-Z0-9-]/g, '_')}`;
            const localFile = `${safeId}.png`;
            const localPath = path.join(IMG_DIR, localFile);

            // Unduh ilustrasi Bahasa Indonesia; jika belum tersedia di server gambar ID, fallback ke gambar EN
            let imgOk = false;
            if (c.image) {
              imgOk = await downloadImage(`${c.image}/low.png`, localPath);
            }
            if (!imgOk) {
              const fallbackEnUrl = `https://assets.tcgdex.net/en/sv/${setId}/${brief.localId}/low.png`;
              await downloadImage(fallbackEnUrl, localPath);
            }

            // Deteksi Kategori (Pokémon / Trainer / Energi) dalam bahasa ID maupun EN
            const cat = (c.category || '').toLowerCase();
            const supertype = (cat.includes('pok') ) ? 'Pokémon'
                            : (cat.includes('energ')) ? 'Energi'
                            : 'Trainer';

            // Deteksi Subtype (Basic, Stage 1, Stage 2, Item, Supporter, Stadium, Tool)
            const stg = (c.stage || '').toLowerCase();
            const trn = (c.trainerType || '').toLowerCase();
            const subtype = (stg.includes('2') || stg.includes('tahap 2')) ? 'Stage 2'
                          : (stg.includes('1') || stg.includes('tahap 1')) ? 'Stage 1'
                          : (trn.includes('supporter') || trn.includes('pendukung')) ? 'Supporter'
                          : (trn.includes('stadium') || trn.includes('stadion')) ? 'Stadium'
                          : (trn.includes('tool') || trn.includes('alat')) ? 'Tool'
                          : (trn.includes('item')) ? 'Item'
                          : 'Basic';

            allCards.push({
              id: safeId,
              lang: lang.toUpperCase(),
              set: setId.toUpperCase(),
              name: c.name,
              supertype,
              subtype,
              isEx: c.name.toLowerCase().endsWith(' ex') || c.suffix === 'EX',
              isAceSpec: (c.rarity || '').toUpperCase().includes('ACE SPEC'),
              evolvesFrom: c.evolveFrom || null,
              type: c.types ? TYPE_MAP[c.types[0]] || 'Bening' : null,
              energyType: supertype === 'Energi' ? detectEnergyType(c.name) : null,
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

            if ((i + 1) % 20 === 0 || i === cardsList.length - 1) {
              process.stdout.write(`\rProgress ${setId.toUpperCase()} [${lang.toUpperCase()}]: ${i + 1}/${cardsList.length} kartu`);
            }
          } catch (e) {
            // Lewati kartu yang error tanpa memutus loop
          }
        }
        console.log('');
      } catch (err) {
        console.log(`Set ${setId.toUpperCase()} (${lang}) belum tersedia, lanjut ke set berikutnya.`);
      }
    }
  }

  fs.writeFileSync(OUT_JSON, JSON.stringify(allCards, null, 2));
  console.log(`\nSelesai! Total ${allCards.length} kartu & ilustrasi lokal tersimpan di www/cards.json.`);
}

run();