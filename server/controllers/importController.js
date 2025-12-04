const csv = require('csv-parser');
const fs = require('fs');
const path = require('path');

const importDrugs = async (req, res) => {
  const db = req.app.locals.db;
  if (!req.file) {
    return res.status(400).json({ status: false, message: 'No file uploaded' });
  }

  const results = [];
  const errors = [];
  let successCount = 0;
  let drugNamesAdded = 0;

  try {
    if (!req.file.path || !fs.existsSync(req.file.path)) {
      return res.status(400).json({ status: false, message: 'Uploaded file not found' });
    }

    await new Promise((resolve, reject) => {
      fs.createReadStream(req.file.path)
        .pipe(csv())
        .on('data', (data) => {
          results.push(data);
        })
        .on('end', () => {
          resolve();
        })
        .on('error', (error) => {
          reject(error);
        });
    });

    if (results.length === 0) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ 
        status: false, 
        message: 'No data found in CSV file' 
      });
    }

    for (const [index, row] of results.entries()) {
      try {
        const drugName = row.Name || row.name;
        
        if (!drugName) {
          throw new Error('Drug name is required');
        }

        const drugType = row.Drug_Type || row['Drug Type'] || row.drug_type || null;

        let typeId = null;
        if (drugType && drugType.trim() !== '') {
          try {
            const typeCheck = await db.query(
              'SELECT id FROM drug_types WHERE type_name = $1',
              [drugType.trim()]
            );

            if (typeCheck.rows.length === 0) {
              const newType = await db.query(
                'INSERT INTO drug_types (type_name) VALUES ($1) RETURNING id',
                [drugType.trim()]
              );
              typeId = newType.rows[0].id;
            } else {
              typeId = typeCheck.rows[0].id;
            }

            const nameCheck = await db.query(
              'SELECT id FROM drug_names WHERE type_id = $1 AND name = $2',
              [typeId, drugName.trim()]
            );

            if (nameCheck.rows.length === 0) {
              await db.query(
                'INSERT INTO drug_names (type_id, name) VALUES ($1, $2) RETURNING id',
                [typeId, drugName.trim()]
              );
              drugNamesAdded++;
            }
          } catch (typeError) {
            // Continue with drug import even if type/name linking fails
          }
        }

        const batchNo = row.Batch_No || row['Batch No'] || row.batch_no || null;
        const stock = parseInt(row.Stock || row.stock) || 0;

        const existingDrug = await db.query(
          'SELECT id, stock FROM drugs WHERE name = $1 AND batch_no = $2 AND created_by = $3',
          [drugName, batchNo, req.user.id]
        );

        if (existingDrug.rows.length > 0) {
          const drug = existingDrug.rows[0];
          const newStock = drug.stock + stock;

          await db.query(
            'UPDATE drugs SET stock = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
            [newStock, drug.id]
          );

          successCount++;
        } else {
          const query = `
            INSERT INTO drugs (
              drug_type, name, batch_no, description, stock,
              mfg_date, exp_date, price, created_by, category
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING id`;

          const values = [
            drugType,
            drugName,
            batchNo,
            row.Description || row.description || '',
            stock,
            row['MFG Date'] || row.mfg_date || null,
            row['EXP Date'] || row.exp_date || null,
            parseFloat(row.Price || row.price) || 0,
            req.user.id,
            row.Category || row.category || null,
          ];

          await db.query(query, values);
          successCount++;
        }
      } catch (error) {
        errors.push({
          row: index + 2,
          error: error.message,
          data: row,
        });
      }
    }

    fs.unlinkSync(req.file.path);

    res.status(200).json({
      status: true,
      message: `CSV import completed with ${successCount} drugs imported and ${drugNamesAdded} drug names added to catalog`,
      successCount,
      drugNamesAdded,
      errors,
    });
  } catch (error) {
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ 
      status: false, 
      message: 'Failed to process CSV file',
      error: error.message 
    });
  }
};

module.exports = {
  importDrugs,
};
