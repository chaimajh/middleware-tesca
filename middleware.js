const express = require('express');
const axios = require('axios');
const { wrapper } = require('axios-cookiejar-support');
const { CookieJar } = require('tough-cookie');
const cron = require('node-cron');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const ODOO_URL = 'http://localhost:8069';
const ODOO_DB = 'tesca_t1';
const ODOO_USER = 'admin@tesca.com';
const ODOO_PASSWORD = 'tesca2024';

const jar = new CookieJar();
const client = wrapper(axios.create({ jar, withCredentials: true }));

let syncLogs = [];
let syncCount = 0;
let isAuthenticated = false;

async function authenticate() {
  try {
    const response = await client.post(
      `${ODOO_URL}/web/session/authenticate`,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'call',
        params: {
          db: ODOO_DB,
          login: ODOO_USER,
          password: ODOO_PASSWORD
        }
      },
      { headers: { 'Content-Type': 'application/json' } }
    );

    const result = response.data.result;
    if (result && result.uid) {
      isAuthenticated = true;
      console.log('✅ Connecté à Odoo, uid:', result.uid);
      return true;
    }
    console.error('❌ Échec auth, résultat:', JSON.stringify(result));
    return false;
  } catch (err) {
    console.error('❌ Erreur auth:', err.message);
    return false;
  }
}

async function getStocks() {
  const response = await client.post(
    `${ODOO_URL}/web/dataset/call_kw`,
    {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.quant',
        method: 'search_read',
        args: [[
          ['location_id.usage', '=', 'internal'],
          ['product_id.active', '=', true]
        ]],
        kwargs: {
          fields: ['product_id', 'quantity', 'location_id'],
          context: { lang: 'fr_FR' }
        }
      }
    },
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (response.data.error) {
    throw new Error(JSON.stringify(response.data.error));
  }
  return response.data.result || [];
}

async function synchroniser() {
  try {
    if (!isAuthenticated) {
      await authenticate();
    }
    const stocks = await getStocks();
    syncCount++;
    const log = {
      time: new Date().toLocaleTimeString('fr-FR'),
      message: `Synchronisation #${syncCount} — ${stocks.length} produits synchronisés`,
      type: 'success'
    };

    stocks.forEach(stock => {
      if (stock.quantity < 100) {
        syncLogs.unshift({
          time: new Date().toLocaleTimeString('fr-FR'),
          message: `⚠ Stock critique : ${stock.product_id[1]} (${stock.quantity} u.)`,
          type: 'warning'
        });
      }
    });

    syncLogs.unshift(log);
    if (syncLogs.length > 20) syncLogs.pop();
    console.log('✅', log.message);
  } catch (err) {
    console.error('❌ Erreur:', err.message);
    isAuthenticated = false;
  }
}

app.get('/api/stocks', async (req, res) => {
  try {
    const stocks = await getStocks();
    res.json(stocks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/logs', (req, res) => {
  res.json({ logs: syncLogs, syncCount });
});

app.get('/api/status', (req, res) => {
  res.json({ status: 'actif', syncCount, isAuthenticated });
});

cron.schedule('*/30 * * * * *', () => {
  synchroniser();
});

app.listen(3000, async () => {
  console.log('🚀 Middleware TESCA démarré sur http://localhost:3000');
  await authenticate();
  await synchroniser();
});