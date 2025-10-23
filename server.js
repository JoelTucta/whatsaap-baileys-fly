// server.js - Baileys microservice para Fly.io (usa auth_info/ montado en volumen)
const express = require('express');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const fetch = require('node-fetch');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');

const GIST_BACKUP = process.env.GIST_BACKUP === 'true';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || null;
const GIST_ID = process.env.GIST_ID || null;
const AUTH_DIR = process.env.AUTH_DIR || './auth_info';

async function backupAuthToGist(folderPath) {
  if (!GITHUB_TOKEN) {
    console.log('No GITHUB_TOKEN definido — saltando backup');
    return;
  }
  const files = {};
  fs.readdirSync(folderPath).forEach(fname => {
    const content = fs.readFileSync(`${folderPath}/${fname}`, 'utf8');
    files[`auth_info/${fname}`] = { content };
  });

  const payload = {
    description: 'Backup auth_info for Baileys (Fly.io)',
    public: false,
    files
  };

  const headers = {
    'Authorization': `token ${GITHUB_TOKEN}`,
    'Content-Type': 'application/json',
    'User-Agent': 'baileys-backup'
  };

  if (GIST_ID) {
    const resp = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ files })
    });
    const data = await resp.json();
    console.log('Gist actualizado:', data.html_url);
    return data;
  } else {
    const resp = await fetch(`https://api.github.com/gists`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    console.log('Gist creado:', data.html_url, 'id=', data.id);
    return data;
  }
}

async function start() {
  const app = express();
  app.use(express.json());

  // Aseguramos carpeta auth_info existe (si montas volumen estará allí)
  try { fs.mkdirSync(AUTH_DIR, { recursive: true }); } catch(e){}

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: true
  });

  sock.ev.process(async (events) => {
    if (events['connection.update']) {
      const update = events['connection.update'];
      if (update.qr) {
        // imprimimos QR en logs (Fly logs lo mostrará)
        qrcode.generate(update.qr, { small: true });
        console.log('QR recibido. Escanéalo con WhatsApp -> Dispositivos vinculados -> Vincular un dispositivo');
      }
      if (update.connection === 'open') {
        console.log('✅ Conectado a WhatsApp');
        if (GIST_BACKUP) {
          try { await backupAuthToGist(AUTH_DIR); } catch(e){ console.error('Backup failed', e); }
        }
      }
      if (update.connection === 'close') {
        console.log('❌ Conexión cerrada:', update.lastDisconnect?.error);
      }
    }
    if (events.creds && events.creds.update) {
      await saveCreds();
      if (GIST_BACKUP) {
        try { await backupAuthToGist(AUTH_DIR); } catch(e){ console.error('Backup failed', e); }
      }
    }
  });

  app.get('/health', (req,res)=>res.json({ok:true}));
  app.post('/send', async (req,res) => {
    try {
      const { jid, message } = req.body;
      if (!jid || !message) return res.status(400).json({ error: 'jid y message son obligatorios' });
      const result = await sock.sendMessage(jid, { text: message });
      res.json({ ok: true, id: result.key });
    } catch (e) {
      console.error('send error', e);
      res.status(500).json({ error: e.message });
    }
  });

  const port = process.env.PORT || 3000;
  app.listen(port, ()=> console.log('API escuchando en puerto', port));
}

start().catch(e=>{ console.error(e); process.exit(1); });
