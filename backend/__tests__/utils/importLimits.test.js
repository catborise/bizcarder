const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const { validateWorkbookArchive } = require('../../utils/importLimits');
const { parseCSV } = require('../../controllers/importController');

test('rejects oversized expanded ZIP entries before workbook parsing', async () => {
    const zip = new JSZip();
    zip.file('xl/worksheets/sheet1.xml', '<worksheet />', { createFolders: false });
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const centralDirectory = buffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buffer.writeUInt32LE(65 * 1024 * 1024, centralDirectory + 24);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizcard-import-'));
    const file = path.join(dir, 'oversized.xlsx');
    try {
        fs.writeFileSync(file, buffer);
        await expect(validateWorkbookArchive(file)).rejects.toMatchObject({ code: 'IMPORT_TOO_LARGE' });
    } finally {
        fs.unlinkSync(file);
        fs.rmdirSync(dir);
    }
});

test('counts invalid CSV rows toward the import processing limit', () => {
    expect(() => parseCSV('Ad,Soyad\n' + ',\n'.repeat(2001))).toThrow('IMPORT_TOO_LARGE');
});
