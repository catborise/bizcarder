const { loadAgendaRange } = require('../entryQueries');
const path = require('path');

const PDFDocument = require('pdfkit-table');
const { addDays, dateDistanceDays, isValidDateString } = require('../dateTime');

const { AgendaError } = require('./errors');
const { sanitizeEntryForAccess } = require('../entryAccess');

async function exportAgendaPdf({ access, query, audit }) {
    try {
        const { ownerId, isOwner } = access;
        const {
            startDate,
            endDate: rawEndDate,
            includePrivate: rawIncludePrivate,
            includeWatermark: rawIncludeWatermark,
            includeContactPhones: rawIncludePhones,
            includeBlankLines: rawIncludeBlankLines,
        } = query;

        if (!isValidDateString(startDate)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }
        const endDate = rawEndDate ? String(rawEndDate) : startDate;
        if (!isValidDateString(endDate) || endDate < startDate) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE_RANGE');
        }

        const diffDays = dateDistanceDays(startDate, endDate);
        if (diffDays > 31) {
            throw new AgendaError('invalid', 'AGENDA_RANGE_TOO_LARGE');
        }

        // Only the actual agenda owner can opt into including private notes in the PDF
        const includePrivate = isOwner && rawIncludePrivate === 'true';
        const includeWatermark = rawIncludeWatermark !== undefined ? rawIncludeWatermark === 'true' : includePrivate;
        const includeContactPhones = rawIncludePhones !== 'false';
        const includeBlankLines = rawIncludeBlankLines !== 'false';

        const [owner, pages, rawEntries] = await loadAgendaRange(access, startDate, endDate, { includePrivate });

        const entries = rawEntries.map((e) => sanitizeEntryForAccess(e, access));

        const doc = new PDFDocument({
            margins: { top: 36, left: 36, right: 36, bottom: 56 },
            size: 'A4',
            layout: 'portrait',
            bufferPages: true,
        });

        const fontPathRegular = path.join(__dirname, '../../fonts/Roboto-Regular.ttf');
        const fontPathBold = path.join(__dirname, '../../fonts/Roboto-Bold.ttf');

        try {
            doc.registerFont('Roboto-Regular', fontPathRegular);
            doc.registerFont('Roboto-Bold', fontPathBold);
        } catch (fontErr) {
            console.error('[AGENDA PDF FONT ERROR]', fontErr.message);
        }

        const isEn = String(query.lang || 'tr')
            .toLowerCase()
            .startsWith('en');
        const locale = isEn ? 'en-US' : 'tr-TR';

        // Use Roboto-Regular compatible status labels (Roboto TTF does not contain ✓/→/✗ glyphs)
        const statusSymbol = (st) => {
            if (st === 'done') return isEn ? '[DONE]' : '[TAMAM]';
            if (st === 'migrated') return isEn ? '[ROLLED]' : '[DEVİR]';
            if (st === 'cancelled') return isEn ? '[CANCEL]' : '[İPTAL]';
            return isEn ? '[OPEN]' : '[AÇIK]';
        };

        // Header Banner (sanitize single-line ownerTitle so footer never wraps onto extra pages)
        const rawOwnerTitle = owner?.displayName || owner?.username || (isEn ? 'Agenda' : 'Ajanda');
        const ownerTitle =
            String(rawOwnerTitle)
                .replace(/[\r\n\t]+/g, ' ')
                .trim()
                .slice(0, 48) || (isEn ? 'Agenda' : 'Ajanda');
        const headerRangeText =
            startDate === endDate
                ? new Date(`${startDate}T00:00:00`).toLocaleDateString(locale, {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                  })
                : `${startDate} — ${endDate} ${isEn ? 'Schedule' : 'Programı'}`;

        doc.font('Roboto-Bold').fontSize(16).fillColor('#0f172a').text(headerRangeText, { align: 'left' });
        doc.font('Roboto-Regular')
            .fontSize(10)
            .fillColor('#475569')
            .text(
                `${isEn ? 'Agenda' : 'Ajanda'}: ${ownerTitle} • ${isEn ? 'Generated' : 'Oluşturulma'}: ${new Date().toLocaleString(locale)}`,
            );
        doc.moveDown(0.6);
        doc.moveTo(36, doc.y).lineTo(559, doc.y).strokeColor('#cbd5e1').lineWidth(1).stroke();
        doc.moveDown(0.8);

        // Build dates list in range
        const dateList = [];
        let cursor = startDate;
        while (cursor <= endDate) {
            dateList.push(cursor);
            cursor = addDays(cursor, 1);
        }

        const pagesByDate = Object.fromEntries(pages.map((p) => [p.date, p]));

        for (const dStr of dateList) {
            const dayEntries = entries.filter((e) => e.date === dStr);
            const dayPage = pagesByDate[dStr];
            const hasFreeform = Boolean(dayPage?.freeformNotes && dayPage.freeformNotes.trim());
            const hasPrivate = Boolean(includePrivate && dayPage?.privateNotes && dayPage.privateNotes.trim());

            if (dateList.length > 1 && dayEntries.length === 0 && !hasFreeform && !hasPrivate) {
                continue;
            }

            if (dateList.length > 1) {
                const dayLabel = new Date(`${dStr}T00:00:00`).toLocaleDateString(locale, {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                });
                doc.font('Roboto-Bold').fontSize(12).fillColor('#1e3a8a').text(dayLabel);
                doc.moveDown(0.3);
            }

            if (dayEntries.length > 0) {
                const rows = dayEntries.map((entry) => {
                    const contactText = (entry.contactLinks || [])
                        .map((link) => {
                            if (includeContactPhones && link.card) {
                                const extras = [link.card.company, link.card.phone].filter(Boolean).join(' • ');
                                return extras
                                    ? `@${link.displayNameSnapshot} (${extras})`
                                    : `@${link.displayNameSnapshot}`;
                            }
                            return `@${link.displayNameSnapshot}`;
                        })
                        .join(', ');

                    const tagText = (entry.tags || []).map((tItem) => `#${tItem.name}`).join(' ');
                    const delegateText =
                        entry.createdBy && Number(entry.createdBy.id) !== Number(ownerId)
                            ? ` [${isEn ? 'Substitute' : 'Vekâleten'}: ${entry.createdBy.displayName || entry.createdBy.username}]`
                            : '';

                    const fullDetails = [entry.content, contactText, tagText, delegateText].filter(Boolean).join(' — ');

                    return [entry.timeSlot || '—', statusSymbol(entry.status), fullDetails];
                });

                await doc.table(
                    {
                        headers: isEn
                            ? ['Time', 'Status', 'Appointment / Phone Note / Task']
                            : ['Saat', 'Durum', 'Program / Telefon Notu / Görev'],
                        rows,
                    },
                    {
                        prepareHeader: () => doc.font('Roboto-Bold').fontSize(9).fillColor('#0f172a'),
                        prepareRow: () => doc.font('Roboto-Regular').fontSize(9).fillColor('#1e293b'),
                        columnsSize: [50, 58, 415],
                    },
                );
            } else {
                doc.font('Roboto-Regular')
                    .fontSize(9.5)
                    .fillColor('#64748b')
                    .text(
                        isEn
                            ? 'No scheduled items or entries for this date.'
                            : 'Bu güne ait saatli program veya madde kaydı bulunmuyor.',
                    );
                doc.moveDown(0.5);
            }

            if (hasFreeform) {
                doc.moveDown(0.3);
                doc.font('Roboto-Bold')
                    .fontSize(10)
                    .fillColor('#0f172a')
                    .text(isEn ? 'Daily Lined Notes:' : 'Günlük Serbest Notlar:');
                doc.font('Roboto-Regular').fontSize(9.5).fillColor('#1e293b').text(dayPage.freeformNotes.trim());
                doc.moveDown(0.5);
            }

            if (hasPrivate) {
                doc.moveDown(0.3);
                doc.font('Roboto-Bold')
                    .fontSize(10)
                    .fillColor('#b45309')
                    .text(isEn ? 'Private Scratchpad:' : 'Özel Karalama (Gizli):');
                doc.font('Roboto-Regular').fontSize(9.5).fillColor('#1e293b').text(dayPage.privateNotes.trim());
                doc.moveDown(0.5);
            }

            doc.moveDown(0.4);
        }

        if (includeBlankLines) {
            doc.moveDown(0.6);
            doc.font('Roboto-Bold')
                .fontSize(10)
                .fillColor('#334155')
                .text(isEn ? 'Meeting / Handwritten Notes Area:' : 'Toplantı / El Yazısı Not Alanı:');
            doc.moveDown(0.3);
            for (let i = 0; i < 7; i++) {
                const lineY = doc.y + 18;
                if (lineY > 758) break;
                doc.moveTo(36, lineY).lineTo(559, lineY).strokeColor('#cbd5e1').lineWidth(0.6).stroke();
                doc.y = lineY + 4;
            }
        }

        // P2-1: Stamp diagonal "HİZMETE ÖZEL / GİZLİ" watermark (when enabled) and "Sayfa X / Y" footer on every buffered page
        const bufferedRange = doc.bufferedPageRange();
        const totalPages = bufferedRange.count || 1;
        for (let i = 0; i < totalPages; i++) {
            const pageIndex = bufferedRange.start + i;
            doc.switchToPage(pageIndex);
            const prevBottomMargin = doc.page.margins.bottom;
            const prevX = doc.x;
            const prevY = doc.y;
            doc.page.margins.bottom = 0;

            if (includeWatermark) {
                const wmText = isEn ? 'CONFIDENTIAL' : 'HİZMETE ÖZEL / GİZLİ';
                doc.save();
                doc.opacity(0.08);
                doc.translate(297, 420).rotate(-38);
                doc.font('Roboto-Bold').fontSize(38).fillColor('#b91c1c');
                const wmWidth = doc.widthOfString(wmText);
                doc.text(wmText, -wmWidth / 2, -18, { lineBreak: false });
                doc.restore();
            }

            doc.save();
            doc.opacity(1);
            doc.moveTo(36, 796).lineTo(559, 796).strokeColor('#cbd5e1').lineWidth(0.6).stroke();
            const footerLeft = `${ownerTitle} • ${startDate === endDate ? startDate : `${startDate} — ${endDate}`}${
                includeWatermark ? (isEn ? ' • CONFIDENTIAL' : ' • HİZMETE ÖZEL / GİZLİ') : ''
            }`;
            const footerRight = `${isEn ? 'Page' : 'Sayfa'} ${i + 1} / ${totalPages}`;
            doc.font('Roboto-Regular').fontSize(8.5).fillColor('#64748b');
            doc.text(footerLeft, 36, 802, { lineBreak: false });
            doc.font('Roboto-Bold').fontSize(8.5).fillColor('#475569');
            const rightWidth = doc.widthOfString(footerRight);
            doc.text(footerRight, Math.max(36, 559 - rightWidth), 802, { lineBreak: false });
            doc.restore();

            doc.x = prevX;
            doc.y = prevY;
            doc.page.margins.bottom = prevBottomMargin;
        }

        doc.end();
        const content = Buffer.concat(await doc.toArray());
        const filename = startDate === endDate ? `ajanda_${startDate}.pdf` : `ajanda_${startDate}_${endDate}.pdf`;

        audit({
            action: 'AGENDA_PDF_EXPORT',
            sourceType: 'agenda_date_range',
            sourceId: `${startDate}..${endDate}`,
            details: `Ajanda PDF çıktısı alındı (${startDate}..${endDate}, ownerId=${ownerId})`,
        }).catch((error) => console.error('[AGENDA PDF AUDIT ERROR]', error));
        return { content, filename };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA PDF EXPORT ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_PDF_EXPORT_FAILED');
    }
}

module.exports = { exportAgendaPdf };
