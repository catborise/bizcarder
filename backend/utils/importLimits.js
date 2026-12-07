const yauzl = require('yauzl');

const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2000;

function tooLarge() {
    const error = new Error('IMPORT_TOO_LARGE');
    error.code = 'IMPORT_TOO_LARGE';
    return error;
}

// Read every entry with a bounded stream before ExcelJS materializes the workbook.
// Count actual bytes too: central-directory sizes alone are attacker-controlled.
function validateWorkbookArchive(filePath) {
    return new Promise((resolve, reject) => {
        yauzl.open(filePath, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
            if (error) return reject(error);
            let declaredBytes = 0;
            let actualBytes = 0;
            let entries = 0;
            const fail = (err) => {
                zip.close();
                reject(err);
            };
            zip.on('error', fail);
            zip.on('end', resolve);
            zip.on('entry', (entry) => {
                declaredBytes += entry.uncompressedSize;
                if (++entries > MAX_ZIP_ENTRIES || declaredBytes > MAX_EXPANDED_BYTES) return fail(tooLarge());
                zip.openReadStream(entry, (err, stream) => {
                    if (err) return fail(err);
                    stream.on('error', fail);
                    stream.on('data', (chunk) => {
                        actualBytes += chunk.length;
                        if (actualBytes > MAX_EXPANDED_BYTES) {
                            stream.destroy();
                            fail(tooLarge());
                        }
                    });
                    stream.on('end', () => zip.readEntry());
                });
            });
            zip.readEntry();
        });
    });
}

let activeImports = 0;
function limitConcurrentImports(req, res, next) {
    if (activeImports >= 1) return res.status(429).json({ errorCode: 'IMPORT_BUSY' });
    activeImports++;
    let released = false;
    const release = () => {
        if (!released) {
            activeImports--;
            released = true;
        }
    };
    res.once('finish', release);
    res.once('close', release);
    next();
}

module.exports = { validateWorkbookArchive, tooLarge, limitConcurrentImports };
