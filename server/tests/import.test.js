require('dotenv').config();
const { expect } = require('chai');
const sinon = require('sinon');
const { importDrugs } = require('../controllers/importController');
const { Pool } = require('pg');
const fs = require('fs');

describe('importDrugs', () => {
  let db;
  let req;
  let res;
  let userId;

  before(async () => {
    // Connect to a test database
    db = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await db.connect();

    // Create a user to be used in the tests
    const { rows } = await db.query(
      "INSERT INTO users (name, email, password, phone, street, city, state, postal_code, license_number, role, status) VALUES ('Test User', 'test@example.com', 'password', '1234567890', '123 Main St', 'Anytown', 'Anystate', '12345', '12345', 'admin', 'Active') RETURNING id"
    );
    userId = rows[0].id;
  });

  after(async () => {
    // Clean up the users table
    await db.query('DELETE FROM users');
    await db.end();
  });

  beforeEach(async () => {
    // Clean up the drugs table before each test
    await db.query('DELETE FROM drugs');

    req = {
      app: {
        locals: {
          db,
        },
      },
      file: {
        path: 'test.csv',
      },
      user: {
        id: userId,
      },
    };
    res = {
      status: sinon.stub().returnsThis(),
      json: sinon.spy(),
    };
  });

  afterEach(() => {
    if (fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  });

  it('should import new drugs from a CSV file', async () => {
    // Mock the CSV file
    const csvData = 'Name,Batch No,Stock,MFG Date,EXP Date,Price\nDrug A,B1,10,2023-01-01,2025-01-01,10.00\nDrug B,B2,20,2023-01-01,2025-01-01,20.00';
    fs.writeFileSync(req.file.path, csvData);

    await importDrugs(req, res);

    const { rows } = await db.query('SELECT * FROM drugs');
    expect(rows.length).to.equal(2);
    expect(rows[0].name).to.equal('Drug A');
    expect(rows[0].stock).to.equal(10);
    expect(rows[1].name).to.equal('Drug B');
    expect(rows[1].stock).to.equal(20);
  });

  it('should update the stock of existing drugs from a CSV file', async () => {
    // Insert a drug to be updated
    await db.query(
      "INSERT INTO drugs (name, batch_no, stock, created_by, mfg_date, exp_date, price) VALUES ('Drug A', 'B1', 10, $1, '2023-01-01', '2025-01-01', 10.00)",
      [userId]
    );

    // Mock the CSV file
    const csvData = 'Name,Batch No,Stock,MFG Date,EXP Date,Price\nDrug A,B1,20,2023-01-01,2025-01-01,10.00';
    fs.writeFileSync(req.file.path, csvData);

    await importDrugs(req, res);

    const { rows } = await db.query("SELECT * FROM drugs WHERE name = 'Drug A'");
    expect(rows.length).to.equal(1);
    expect(rows[0].stock).to.equal(30);
  });

  it('should import new drugs with null dates from a CSV file', async () => {
    // Mock the CSV file
    const csvData = 'Name,Batch No,Stock,Price\nDrug A,B1,10,10.00\nDrug B,B2,20,20.00';
    fs.writeFileSync(req.file.path, csvData);

    await importDrugs(req, res);

    const { rows } = await db.query('SELECT * FROM drugs');
    expect(rows.length).to.equal(2);
    expect(rows[0].name).to.equal('Drug A');
    expect(rows[0].stock).to.equal(10);
    expect(rows[1].name).to.equal('Drug B');
    expect(rows[1].stock).to.equal(20);
    expect(rows[0].mfg_date).to.be.null;
    expect(rows[0].exp_date).to.be.null;
  });

  it('should import new drugs with dates from a CSV file', async () => {
    // Mock the CSV file
    const csvData = 'Name,Batch No,Stock,MFG Date,EXP Date,Price\nDrug A,B1,10,2023-01-01,2025-01-01,10.00\nDrug B,B2,20,2023-01-01,2025-01-01,20.00';
    fs.writeFileSync(req.file.path, csvData);

    await importDrugs(req, res);

    const { rows } = await db.query('SELECT * FROM drugs');
    expect(rows.length).to.equal(2);
    expect(rows[0].name).to.equal('Drug A');
    expect(rows[0].stock).to.equal(10);
    expect(rows[1].name).to.equal('Drug B');
    expect(rows[1].stock).to.equal(20);
    expect(rows[0].mfg_date).to.deep.equal(new Date('2023-01-01'));
    expect(rows[0].exp_date).to.deep.equal(new Date('2025-01-01'));
  });
});
