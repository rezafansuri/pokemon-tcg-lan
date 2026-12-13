const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = 8080;

let CARD_DB = [];
const dbPath = path.join(__dirname, 'www', 'cards.json');
if (fs.existsSync(dbPath)) {
  CARD_DB = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  console.log(`Database lokal dimuat: ${CARD_DB.length} kartu siap.`);
}

const server = http.createServer((req, res) => {
  const safeUrl = req.url.split('?')[0];
  const filePath = path.join(__dirname, 'www', safeUrl === '/' ? 'index.html' : safeUrl);
  const ext = path.extname(filePath);
  const mime = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp'
  };
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

const wss = new WebSocket.Server({ server });

function sendWarn(ws, message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'WARN', message }));
  }
}

function broadcastEvent(type, payload) {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type, ...payload }));
    }
  });
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function validateAndBuildDeck(cardIds, ownerPrefix) {
  if (!Array.isArray(cardIds) || cardIds.length !== 60) {
    return { error: `Deck harus berjumlah tepat 60 kartu (saat ini: ${cardIds?.length || 0}).` };
  }
  const nameCounts = {};
  let aceSpecCount = 0;
  let basicCount = 0;
  const deck = [];

  for (let i = 0; i < cardIds.length; i++) {
    const base = CARD_DB.find(c => c.id === cardIds[i]);
    if (!base) return { error: `ID Kartu tidak ditemukan: ${cardIds[i]}. Pastikan database kartu sudah sinkron.` };

    const isBasicEnergy = base.supertype === 'Energi' && base.subtype === 'Basic';
    if (!isBasicEnergy) {
      nameCounts[base.name] = (nameCounts[base.name] || 0) + 1;
      if (nameCounts[base.name] > 4) {
        return { error: `Aturan Resmi: Kartu "${base.name}" melebihi batas maksimal 4 lembar dalam 1 deck.` };
      }
    }
    if (base.isAceSpec) {
      aceSpecCount++;
      if (aceSpecCount > 1) {
        return { error: 'Aturan Resmi: Maksimal hanya boleh 1 kartu ACE SPEC per deck.' };
      }
    }
    if (base.supertype === 'Pokémon' && base.subtype === 'Basic') basicCount++;

    deck.push({
      ...JSON.parse(JSON.stringify(base)),
      uid: `${ownerPrefix}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      currentHp: base.hp || 0,
      energies: [],
      status: null,
      turnPlayed: 0
    });
  }
  if (basicCount === 0) {
    return { error: 'Aturan Resmi: Deck wajib memiliki minimal 1 Pokémon Basic.' };
  }

  return { deck: shuffleArray(deck) };
}

let gameState = {
  phase: 'WAITING',
  turnNumber: 1,
  activePlayer: 0,
  turnDuration: 60, // default 60 detik (0 = tanpa batas)
  timeLeft: 60,
  stadium: null,
  winner: null,
  log: ['Menunggu 2 pemain bergabung dengan Deck 60 Kartu...'],
  players: [null, null]
};

// Timer Interval Server (berjalan setiap 1 detik)
setInterval(() => {
  if (gameState.phase === 'PLAYING' && gameState.turnDuration > 0) {
    gameState.timeLeft--;
    if (gameState.timeLeft <= 0) {
      const currentName = gameState.players[gameState.activePlayer]?.name || 'Pemain';
      addLog(`⏰ Waktu giliran ${currentName} habis! Giliran otomatis berpindah.`);
      switchTurn();
    }
    broadcastState();
  }
}, 1000);

function createPlayerState(name, validDeck) {
  let deck, hand, hasBasic = false;
  while (!hasBasic) {
    deck = shuffleArray([...validDeck]);
    hand = deck.splice(0, 7);
    hasBasic = hand.some(c => c.supertype === 'Pokémon' && c.subtype === 'Basic');
  }
  const prizes = deck.splice(0, 6);
  return {
    name,
    deck,
    hand,
    prizes,
    active: null,
    bench: [],
    trash: [],
    energyAttachedThisTurn: false,
    supporterUsedThisTurn: false,
    retreatedThisTurn: false
  };
}

function broadcastState() {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN && client.playerIndex !== undefined) {
      const idx = client.playerIndex;
      const opp = gameState.players[idx === 0 ? 1 : 0];
      client.send(JSON.stringify({
        type: 'STATE',
        data: {
          phase: gameState.phase,
          turnNumber: gameState.turnNumber,
          activePlayer: gameState.activePlayer,
          turnDuration: gameState.turnDuration,
          timeLeft: gameState.timeLeft,
          stadium: gameState.stadium,
          myIndex: idx,
          winner: gameState.winner,
          log: gameState.log.slice(-8),
          me: gameState.players[idx],
          opponent: opp ? {
            name: opp.name,
            deckCount: opp.deck.length,
            handCount: opp.hand.length,
            prizeCount: opp.prizes.length,
            active: opp.active,
            bench: opp.bench,
            trashCount: opp.trash.length
          } : null
        }
      }));
    }
  });
}

function addLog(msg) {
  gameState.log.push(msg);
}

function switchTurn() {
  gameState.turnNumber++;
  gameState.activePlayer = gameState.activePlayer === 0 ? 1 : 0;
  gameState.timeLeft = gameState.turnDuration;

  const nextP = gameState.players[gameState.activePlayer];
  nextP.energyAttachedThisTurn = false;
  nextP.supporterUsedThisTurn = false;
  nextP.retreatedThisTurn = false;

  if (nextP.deck.length === 0) {
    gameState.phase = 'GAMEOVER';
    gameState.winner = gameState.players[gameState.activePlayer === 0 ? 1 : 0].name;
    addLog(`🏆 ${gameState.winner} MENANG karena Deck lawan habis!`);
    return;
  }

  nextP.hand.push(nextP.deck.pop());
  addLog(`--- Giliran ${gameState.turnNumber}: ${nextP.name} menarik 1 kartu ---`);
  broadcastEvent('TURN_BANNER', { playerName: nextP.name, turnNumber: gameState.turnNumber });
}

function checkKO(attackerIdx, defenderIdx) {
  const attacker = gameState.players[attackerIdx];
  const defender = gameState.players[defenderIdx];
  if (defender.active && defender.active.currentHp <= 0) {
    const koCard = defender.active;
    addLog(`${koCard.name} milik ${defender.name} KO!`);
    defender.trash.push(koCard, ...koCard.energies);
    defender.active = null;

    const prizeTake = koCard.isEx ? 2 : 1;
    for (let i = 0; i < prizeTake; i++) {
      if (attacker.prizes.length > 0) attacker.hand.push(attacker.prizes.pop());
    }
    addLog(`${attacker.name} mengambil ${prizeTake} Kartu Point!`);

    if (attacker.prizes.length === 0) {
      gameState.phase = 'GAMEOVER';
      gameState.winner = attacker.name;
      addLog(`🏆 ${attacker.name} MENANG (Semua Kartu Point terambil)!`);
      return;
    }
    if (defender.bench.length > 0) {
      defender.active = defender.bench.shift();
      addLog(`${defender.active.name} maju ke Arena Aktif.`);
    } else {
      gameState.phase = 'GAMEOVER';
      gameState.winner = attacker.name;
      addLog(`🏆 ${attacker.name} MENANG (Lawan kehabisan Pokémon)!`);
    }
  }
}

wss.on('connection', ws => {
  ws.on('message', raw => {
    const msg = JSON.parse(raw);

    // Pengaturan waktu giliran
    if (msg.type === 'SET_SETTINGS') {
      const dur = parseInt(msg.turnDuration, 10);
      if (!isNaN(dur) && dur >= 0) {
        gameState.turnDuration = dur;
        gameState.timeLeft = dur;
        addLog(`⚙️ Pengaturan waktu giliran diubah menjadi: ${dur === 0 ? 'Tanpa Batas' : dur + ' detik'}.`);
        broadcastState();
      }
      return;
    }

    // Pemain bergabung ke arena
    if (msg.type === 'JOIN') {
      const slot = gameState.players[0] === null ? 0 : (gameState.players[1] === null ? 1 : -1);
      if (slot === -1) return sendWarn(ws, 'Ruang pertandingan sudah penuh (maksimal 2 pemain).');

      const built = validateAndBuildDeck(msg.deckIds, `P${slot + 1}`);
      if (built.error) return sendWarn(ws, built.error);

      if (typeof msg.turnDuration === 'number' && slot === 0) {
        gameState.turnDuration = msg.turnDuration;
        gameState.timeLeft = msg.turnDuration;
      }

      ws.playerIndex = slot;
      gameState.players[slot] = createPlayerState(msg.name || `Pelatih ${slot + 1}`, built.deck);
      addLog(`${gameState.players[slot].name} bergabung dengan deck kustom (60 kartu)!`);

      if (gameState.players[0] && gameState.players[1]) {
        gameState.phase = 'SETUP';
        addLog('Kedua pemain siap! Taruh 1 Pokémon Basic dari tangan ke Arena Aktif.');
      }
      broadcastState();
      return;
    }

    const idx = ws.playerIndex;
    if (idx === undefined || !gameState.players[idx]) return;
    const me = gameState.players[idx];
    const opp = gameState.players[idx === 0 ? 1 : 0];

    // Memainkan kartu dari tangan
    if (msg.type === 'PLAY_CARD') {
      const cardIdx = me.hand.findIndex(c => c.uid === msg.uid);
      if (cardIdx === -1) return;
      const card = me.hand[cardIdx];

      // FASE SETUP AWAL
      if (gameState.phase === 'SETUP') {
        if (me.active) {
          return sendWarn(ws, 'Anda sudah memilih Pokémon Aktif. Tunggu lawan menyiapkan Pokémon Aktifnya.');
        }
        if (card.supertype !== 'Pokémon' || card.subtype !== 'Basic') {
          return sendWarn(ws, `Kartu "${card.name}" bukan Pokémon Basic! Pada awal permainan, Anda wajib memilih Pokémon Basic untuk Arena Aktif.`);
        }
        me.active = me.hand.splice(cardIdx, 1)[0];
        me.active.turnPlayed = 0;
        addLog(`${me.name} menurunkan ${me.active.name} ke Arena Aktif.`);

        if (gameState.players[0].active && gameState.players[1].active) {
          gameState.phase = 'PLAYING';
          gameState.activePlayer = Math.random() < 0.5 ? 0 : 1;
          gameState.timeLeft = gameState.turnDuration;
          const starter = gameState.players[gameState.activePlayer];
          starter.hand.push(starter.deck.pop());
          addLog(`Lempar koin: ${starter.name} jalan duluan & menarik 1 kartu.`);
          broadcastEvent('TURN_BANNER', { playerName: starter.name, turnNumber: 1 });
        }
        broadcastState();
        return;
      }

      if (gameState.phase !== 'PLAYING') {
        return sendWarn(ws, 'Pertandingan belum dimulai atau sudah selesai.');
      }
      if (gameState.activePlayer !== idx) {
        return sendWarn(ws, `Belum giliran Anda! Sekarang adalah giliran ${opp.name}.`);
      }

      // 1. Pokémon Basic -> Cadangan
      if (card.supertype === 'Pokémon' && card.subtype === 'Basic') {
        if (me.bench.length >= 5) {
          return sendWarn(ws, 'Slot Cadangan (Bench) sudah penuh! Maksimal hanya 5 Pokémon di Cadangan.');
        }
        const pkm = me.hand.splice(cardIdx, 1)[0];
        pkm.turnPlayed = gameState.turnNumber;
        me.bench.push(pkm);
        addLog(`${me.name} menaruh ${pkm.name} ke Cadangan.`);
      }
      // 2. Evolusi Pokémon (Stage 1 / Stage 2)
      else if (card.supertype === 'Pokémon' && (card.subtype === 'Stage 1' || card.subtype === 'Stage 2')) {
        const allField = [me.active, ...me.bench].filter(Boolean);
        const preEvo = allField.find(t => t.name === card.evolvesFrom);
        if (!preEvo) {
          return sendWarn(ws, `Tidak ada "${card.evolvesFrom}" di Arena Aktif maupun Cadangan untuk dievolusikan menjadi ${card.name}!`);
        }
        if (preEvo.turnPlayed >= gameState.turnNumber) {
          return sendWarn(ws, `${preEvo.name} baru saja dimainkan pada giliran ini. Tunggu giliran berikutnya untuk mengevolusikannya.`);
        }
        const evo = me.hand.splice(cardIdx, 1)[0];
        evo.currentHp = Math.max(10, evo.hp - (preEvo.hp - preEvo.currentHp));
        evo.energies = preEvo.energies;
        evo.turnPlayed = gameState.turnNumber;
        if (me.active?.uid === preEvo.uid) me.active = evo;
        else me.bench[me.bench.findIndex(b => b.uid === preEvo.uid)] = evo;
        addLog(`${me.name} mengevolusikan ${preEvo.name} menjadi ${evo.name}!`);
      }
      // 3. Pasang Energi (1x per giliran)
      else if (card.supertype === 'Energi') {
        if (me.energyAttachedThisTurn) {
          return sendWarn(ws, 'Anda sudah memasang 1 Kartu Energi pada giliran ini! Maksimal 1 Energi per giliran.');
        }
        if (!me.active) {
          return sendWarn(ws, 'Tidak ada Pokémon di Arena Aktif untuk dipasangi Energi.');
        }
        me.active.energies.push(me.hand.splice(cardIdx, 1)[0]);
        me.energyAttachedThisTurn = true;
        addLog(`${me.name} memasang ${card.name} ke ${me.active.name}.`);
      }
      // 4. Kartu Trainer (Bahasa Indonesia & Inggris)
      else if (card.supertype === 'Trainer') {
        if (card.subtype === 'Supporter') {
          if (gameState.turnNumber === 1) {
            return sendWarn(ws, 'Pemain pertama tidak diperbolehkan memainkan kartu Supporter pada giliran ke-1!');
          }
          if (me.supporterUsedThisTurn) {
            return sendWarn(ws, 'Anda sudah menggunakan 1 kartu Supporter pada giliran ini!');
          }
          me.supporterUsedThisTurn = true;
        }
        const trn = me.hand.splice(cardIdx, 1)[0];
        if (trn.subtype === 'Stadium') {
          gameState.stadium = trn;
          addLog(`${me.name} memasang Stadium: ${trn.name}.`);
        } else {
          me.trash.push(trn);
          const tName = trn.name.toLowerCase();

          if (tName.includes('potion') || tName.includes('ramuan')) {
            if (me.active) me.active.currentHp = Math.min(me.active.hp, me.active.currentHp + 30);
          } else if (tName.includes('switch') || tName.includes('tukar')) {
            if (me.bench.length > 0) {
              const old = me.active;
              me.active = me.bench.shift();
              me.bench.push(old);
            }
          } else if (tName.includes('penelitian profesor') || tName.includes('professor')) {
            me.trash.push(...me.hand.splice(0));
            for (let i = 0; i < 7 && me.deck.length > 0; i++) me.hand.push(me.deck.pop());
          } else if (tName.includes('nemona')) {
            for (let i = 0; i < 3 && me.deck.length > 0; i++) me.hand.push(me.deck.pop());
          } else if (tName.includes('iono')) {
            // Iono: Kocok tangan ke bawah deck, tarik kartu sejumlah sisa Kartu Point masing-masing
            me.deck.unshift(...me.hand.splice(0));
            const myDraw = me.prizes.length;
            for (let i = 0; i < myDraw && me.deck.length > 0; i++) me.hand.push(me.deck.pop());

            if (opp) {
              opp.deck.unshift(...opp.hand.splice(0));
              const oppDraw = opp.prizes.length;
              for (let i = 0; i < oppDraw && opp.deck.length > 0; i++) opp.hand.push(opp.deck.pop());
            }
          } else if (tName.includes('perintah bos') || tName.includes("boss's orders")) {
            if (opp && opp.bench.length > 0) {
              const oldOppActive = opp.active;
              opp.active = opp.bench.shift();
              if (oldOppActive) opp.bench.push(oldOppActive);
            }
          } else {
            // Efek standar kartu Trainer penarik kartu (tarik 2 kartu)
            for (let i = 0; i < 2 && me.deck.length > 0; i++) me.hand.push(me.deck.pop());
          }
          addLog(`${me.name} memainkan Trainer: ${trn.name}.`);
        }
      }
      broadcastState();
    }

    // Mundur (Retreat)
    if (msg.type === 'RETREAT') {
      if (gameState.phase !== 'PLAYING' || gameState.activePlayer !== idx) {
        return sendWarn(ws, 'Bukan giliran Anda untuk memundurkan Pokémon.');
      }
      if (me.retreatedThisTurn) {
        return sendWarn(ws, 'Anda sudah melakukan Mundur (Retreat) pada giliran ini (maksimal 1x per giliran).');
      }
      if (me.bench.length === 0) {
        return sendWarn(ws, 'Tidak ada Pokémon di Cadangan untuk menggantikan posisi Arena Aktif!');
      }
      const cost = me.active.retreatCost || 0;
      if (me.active.energies.length < cost) {
        return sendWarn(ws, `Energi tidak cukup untuk Mundur! Butuh ${cost} Energi, terpasang ${me.active.energies.length}.`);
      }
      me.trash.push(...me.active.energies.splice(0, cost));
      const oldActive = me.active;
      me.active = me.bench.shift();
      me.bench.push(oldActive);
      me.retreatedThisTurn = true;
      addLog(`${me.name} memundurkan ${oldActive.name} & memajukan ${me.active.name}.`);
      broadcastState();
    }

    // Serangan Pokémon
    if (msg.type === 'ATTACK') {
      if (gameState.phase !== 'PLAYING' || gameState.activePlayer !== idx) {
        return sendWarn(ws, 'Bukan giliran Anda untuk menyerang!');
      }
      if (gameState.turnNumber === 1) {
        return sendWarn(ws, 'Aturan Resmi: Pemain yang jalan pertama tidak boleh menyerang pada giliran ke-1!');
      }
      const atk = me.active?.attacks[msg.attackIndex];
      if (!atk || !opp.active) return;
      if (me.active.energies.length < atk.cost.length) {
        return sendWarn(ws, `Energi belum cukup untuk serangan "${atk.name}"! Butuh ${atk.cost.length} Energi, saat ini terpasang ${me.active.energies.length}.`);
      }

      let dmg = atk.damage;
      if (opp.active.weakness === me.active.type) {
        dmg *= 2;
        addLog(`Kelemahan tipe! Kerusakan menjadi ${dmg}!`);
      }
      if (opp.active.resistance === me.active.type) {
        dmg = Math.max(0, dmg - 30);
        addLog(`Resistansi tipe! Kerusakan berkurang menjadi ${dmg}.`);
      }

      opp.active.currentHp -= dmg;
      addLog(`${me.active.name} memakai ${atk.name} (${dmg} damage) ke ${opp.active.name}!`);
      checkKO(idx, idx === 0 ? 1 : 0);

      if (gameState.phase === 'PLAYING') switchTurn();
      broadcastState();
    }

    // Selesai Giliran Manual
    if (msg.type === 'END_TURN') {
      if (gameState.phase !== 'PLAYING' || gameState.activePlayer !== idx) {
        return sendWarn(ws, 'Bukan giliran Anda!');
      }
      switchTurn();
      broadcastState();
    }

    // Reset Arena
    if (msg.type === 'RESET') {
      gameState = {
        phase: 'WAITING',
        turnNumber: 1,
        activePlayer: 0,
        turnDuration: gameState.turnDuration,
        timeLeft: gameState.turnDuration,
        stadium: null,
        winner: null,
        log: ['Arena di-reset.'],
        players: [null, null]
      };
      wss.clients.forEach(c => delete c.playerIndex);
      broadcastState();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Server LAN aktif di port ${PORT}`));