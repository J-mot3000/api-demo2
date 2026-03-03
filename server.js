// Load express
const express = require('express');
// load cors
const cors = require('cors');
const path = require('path');
// create express server
const app = express();

const sql = require('mssql/msnodesqlv8');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
// storing port number
const PORT = 3000;

// must be used first
app.use(cors({origin: process.env.CLIENT_ORIGIN}));
app.use(express.json());


// SQL configuration
const trustCert = process.env.SQL_TRUST_CERT === 'true';
const odbcDriver = process.env.SQL_ODBC_DRIVER || 'ODBC Driver 18 for SQL Server';
const sqlConfig = {
  connectionString: `Driver={${odbcDriver}};Server=${process.env.SQL_SERVER};Database=${process.env.SQL_DATABASE};Trusted_Connection=Yes;TrustServerCertificate=${trustCert ? 'Yes' : 'No'};`,
  options: {
    trustedConnection: true,
    trustServerCertificate: trustCert
  }
};

let poolPromise = sql.connect(sqlConfig)
  .then(pool => { console.log('✓ Connected to SQL Server (Windows Auth)'); return pool; })
  .catch(err => {
    console.error('SQL connect error:', err);
    return null;
  });

const recordStore = [];
let nextRecordId = 1;

async function getPoolOrFail() {
  return poolPromise;
}


// Create
// app.post('/api/records',(req, res) => {
//     // Goal: Create a new record
//     // store request 
//     const record ={
//         id: Date.now().toString(),
//         name: req.body.name,
//         notes: req.body.notes
//     };
//     recordStore.push(record);
//     res.status(201).json(record);
// });


app.post('/api/records', async (req, res) => {
  try {
    const { name, notes } = req.body;
    if (!name) return res.status(400).json({ error: 'name is required' });
    const pool = await getPoolOrFail();
    if (!pool) {
      const record = { id: String(nextRecordId++), name, notes: notes || null };
      recordStore.unshift(record);
      return res.status(201).json(record);
    }
    const result = await pool.request()
      .input('Name', sql.NVarChar(100), name)
      .input('Notes', sql.NVarChar(sql.MAX), notes || null)
      .query(`INSERT INTO dbo.Records (Name, Notes)
              VALUES (@Name, @Notes);
              SELECT SCOPE_IDENTITY() AS Id;`);
    const id = result.recordset[0].Id;
    res.status(201).json({ id: String(id), name, notes: notes || null });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});


// Read all
// app.get('/api/records', (req,res) =>{
//     res.json(recordStore)//recordStore is where we are storing the records
// });

app.get('/api/records', async (req, res) => {
  try {
    const pool = await getPoolOrFail();
    if (!pool) return res.json(recordStore);
    const result = await pool.request()
      .query('SELECT Id, Name, Notes FROM dbo.Records ORDER BY Id DESC');
    const rows = result.recordset.map(r => ({ id: String(r.Id), name: r.Name, notes: r.Notes }));
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// Read one
// app.get('/api/records/:id',(req,res)=>{
//     const oneRecord = recordStore.find(r => r.id === req.params.id);
//     if(!oneRecord) return res.status(404).json({error: 'Not Found'});
//     res.json(oneRecord);
// });


app.get('/api/records/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'invalid id' });
    const pool = await getPoolOrFail();
    if (!pool) {
      const oneRecord = recordStore.find(r => Number.parseInt(r.id, 10) === id);
      if (!oneRecord) return res.status(404).json({ error: 'Not found' });
      return res.json(oneRecord);
    }
    const result = await pool.request()
      .input('Id', sql.Int, id)
      .query('SELECT Id, Name, Notes FROM dbo.Records WHERE Id=@Id');
    if (result.recordset.length === 0) return res.status(404).json({ error: 'Not found' });
    const r = result.recordset[0];
    res.json({ id: String(r.Id), name: r.Name, notes: r.Notes });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});


// Update
// app.put('/api/records/:id', (req,res) => {
//     const recordIndex = recordStore.findIndex(r => r.id === params.id);
//     if(recordIndex === -1) return res.status(404).json({error: 'Not Found'});
//     const currentRecordIndex = recordStore[recordIndex];
//     const updatedRecord = {
//         id:currentRecordIndex.id,//keeping the same id
//         name: req.body.name,
//         notes: req.body.notes
//     };
//     recordStore[recordIndex] = updatedRecord;
//     res.json(updatedRecord);
// });

app.put('/api/records/:id', async (req, res) => {
  try {
    const { name, notes } = req.body;
    if (!name) return res.status(400).json({ error: 'name is required' });
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'invalid id' });
    const pool = await getPoolOrFail();
    if (!pool) {
      const currentRecordIndex = recordStore.findIndex(r => Number.parseInt(r.id, 10) === id);
      if (currentRecordIndex === -1) return res.status(404).json({ error: 'Not found' });
      const updatedRecord = { id: String(id), name, notes: notes || null };
      recordStore[currentRecordIndex] = updatedRecord;
      return res.json(updatedRecord);
    }
    const exists = await pool.request().input('Id', sql.Int, id)
      .query('SELECT 1 FROM dbo.Records WHERE Id=@Id');
    if (exists.recordset.length === 0) return res.status(404).json({ error: 'Not found' });

    await pool.request()
      .input('Id', sql.Int, id)
      .input('Name', sql.NVarChar(100), name)
      .input('Notes', sql.NVarChar(sql.MAX), notes || null)
      .query('UPDATE dbo.Records SET Name=@Name, Notes=@Notes WHERE Id=@Id');

    res.json({ id: String(id), name, notes: notes || null });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// Delete
// app.delete('/api/records/:id', (req, res) => {
//     const currentRecordIndex = recordStore.findIndex(r => r.id === req.params.id);
//     if (currentRecordIndex === -1) return res.status(404).json({error: 'Not Found'});
//     const deleted = recordStore.splice(currentRecordIndex,1)[0];
//     res.json(deleted);
// });


app.delete('/api/records/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'invalid id' });
    const pool = await getPoolOrFail();
    if (!pool) {
      const currentRecordIndex = recordStore.findIndex(r => Number.parseInt(r.id, 10) === id);
      if (currentRecordIndex === -1) return res.status(404).json({ error: 'Not found' });
      const deleted = recordStore.splice(currentRecordIndex, 1)[0];
      return res.json({ id: deleted.id });
    }
    const result = await pool.request().input('Id', sql.Int, id)
      .query('DELETE FROM dbo.Records WHERE Id=@Id');
    if (result.rowsAffected[0] === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ id: String(id) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});


// app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));

app.listen(process.env.PORT || 3000, () => {
  console.log(`API running on http://localhost:${process.env.PORT || 3000}`);
});


