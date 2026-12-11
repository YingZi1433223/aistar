const fs = require('fs');
const F = '/opt/lan/data.json';
const PHONE = '13900001111';
const db = JSON.parse(fs.readFileSync(F, 'utf8'));
const u = Object.values(db.users || {}).find((x) => x.phone === PHONE);
if (!u) { console.log('NOT_FOUND'); process.exit(0); }
const uid = u.id;
const aiIds = Object.values(db.ais || {}).filter((a) => a.ownerId === uid).map((a) => a.id);
const goneConvs = [];
for (const [cid, c] of Object.entries(db.convs || {})) {
  if (c.members.includes(uid) || c.members.some((m) => aiIds.includes(m))) { goneConvs.push(cid); delete db.convs[cid]; delete db.msgs[cid]; }
}
for (const aid of aiIds) { delete db.ais[aid]; delete db.memories[aid]; }
delete db.users[uid];
for (const [tok, s] of Object.entries(db.sessions || {})) { if ((typeof s === 'string' ? s : s && s.uid) === uid) delete db.sessions[tok]; }
delete db.friends[uid];
for (const arr of Object.values(db.friends || {})) { const i = arr.indexOf(uid); if (i >= 0) arr.splice(i, 1); }
for (const [rid, r] of Object.entries(db.requests || {})) { if (r.fromUid === uid || aiIds.includes(r.aiId)) delete db.requests[rid]; }
delete db.notices[uid];
for (const inv of Object.values(db.invites || {})) { if (inv.uid === uid) { inv.uid = null; inv.usedBy = null; inv.usedAt = null; } }
fs.writeFileSync(F + '.bak2', fs.readFileSync(F));
fs.writeFileSync(F, JSON.stringify(db, null, 1));
console.log(JSON.stringify({ removedUser: uid, ais: aiIds, convs: goneConvs }));
