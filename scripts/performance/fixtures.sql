BEGIN;

INSERT INTO "Users" (username, email, "displayName", password, "isApproved", "createdAt", "updatedAt")
SELECT 'perf_' || n, 'perf_' || n || '@example.test', 'Benchmark User ' || n,
       CASE WHEN n <= 2 THEN :'password_hash' END, true, now(), now()
FROM generate_series(1, 30) AS n
ORDER BY n;

INSERT INTO "SystemSettings" (key, value, "createdAt", "updatedAt")
VALUES ('logRetentionLimit', '50000', now(), now())
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

INSERT INTO "BusinessCards"
    ("ownerId", "firstName", "lastName", company, email, city, visibility, "createdAt", "updatedAt")
SELECT u.id, 'Contact', 'Number ' || n, 'Company ' || n % 40, u.username || '.' || n || '@example.test',
       CASE WHEN n % 3 = 0 THEN 'Ankara' ELSE 'Istanbul' END,
       (CASE WHEN n % 5 = 0 THEN 'public' ELSE 'private' END)::"enum_BusinessCards_visibility",
       TIMESTAMPTZ '2026-06-01' + (u.id * 400 + n) * INTERVAL '1 second', now()
FROM "Users" u CROSS JOIN generate_series(1, 400) AS n
ORDER BY u.id, n;

INSERT INTO "Tags" (name, "ownerId", "createdAt", "updatedAt")
SELECT 'Account tag ' || id, id, now(), now() FROM "Users";

INSERT INTO "BusinessCardTags" ("cardId", "tagId", "createdAt", "updatedAt")
SELECT c.id, t.id, now(), now()
FROM "BusinessCards" c JOIN "Tags" t ON t."ownerId" = c."ownerId" WHERE c.id % 3 = 0;

INSERT INTO "AgendaPages" ("ownerId", date, "freeformNotes", "privateNotes", "createdAt", "updatedAt")
SELECT u.id, DATE '2026-05-01' + d,
       CASE WHEN d % 4 = 0 THEN 'Quarterly planning notes' ELSE 'Daily contact notes' END,
       CASE WHEN d % 6 = 0 THEN 'Private quarterly notes' ELSE '' END,
       now(), now()
FROM "Users" u CROSS JOIN generate_series(0, 89) AS d
ORDER BY u.id, d;

INSERT INTO "AgendaEntries"
    ("ownerId", "createdByUserId", date, "entryType", "timeSlot", content, status, "isPrivate", "sortOrder", "createdAt", "updatedAt")
SELECT p."ownerId", p."ownerId", p.date,
       (CASE WHEN n <= 2 THEN 'schedule' WHEN n <= 5 THEN 'task' ELSE 'note' END)::"enum_AgendaEntries_entryType",
       CASE n WHEN 1 THEN '09:00' WHEN 2 THEN '14:00' END,
       (CASE WHEN n % 3 = 0 THEN 'Quarterly follow-up ' ELSE 'Contact follow-up ' END) || p.date || ' / ' || n,
       (CASE WHEN n % 4 = 0 THEN 'done' ELSE 'open' END)::"enum_AgendaEntries_status",
       n = 8, n, now(), now()
FROM "AgendaPages" p CROSS JOIN generate_series(1, 8) AS n
ORDER BY p.id, n;

INSERT INTO "AgendaEntryContacts" ("entryId", "cardId", "displayNameSnapshot", "createdAt", "updatedAt")
SELECT e.id, c.id, c."firstName" || ' ' || c."lastName", now(), now()
FROM "AgendaEntries" e
JOIN "BusinessCards" c ON c.id = ((e."ownerId" - 1) * 400) + (e.id % 400) + 1
WHERE e.id % 3 = 0;

INSERT INTO "AgendaDelegations"
    ("principalUserId", "delegateUserId", permission, "startsAt", "endsAt", "createdAt", "updatedAt")
VALUES (1, 2, 'write', now() - INTERVAL '1 day', now() + INTERVAL '1 day', now(), now());

INSERT INTO "AuditLogs" (action, details, "userId", "createdAt", "updatedAt")
SELECT 'AGENDA_ENTRY_CREATE',
       format('Ajanda kaydı eklendi (%s, id=%s, ownerId=%s, actorId=%s)', e.date, e.id, e."ownerId", e."ownerId"),
       e."ownerId", TIMESTAMPTZ '2026-07-01' + e.id * INTERVAL '1 second', now()
FROM "AgendaEntries" e;

INSERT INTO "AuditLogs" (action, details, "userId", "createdAt", "updatedAt")
SELECT 'CARD_CREATE', 'Synthetic card event ' || n, 1 + n % 30, TIMESTAMPTZ '2026-07-02' + n * INTERVAL '1 second', now()
FROM generate_series(1, 24000) AS n;

COMMIT;
