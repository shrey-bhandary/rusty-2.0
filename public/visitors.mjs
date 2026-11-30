// Offline-first Visitor Database for Rusty 2.0 (stored locally on the Admin Phone)
// Works 100% offline with optional background sync to /api/visitors when online.

const STORAGE_KEY = 'rusty-visitors-v1';

export function loadVisitors() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persist(list) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch {}
}

export function addVisitor({ name, college = '', instagram = '', followed = false, gameScore = null, notes = '' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const cleanHandle = String(instagram || '').trim().replace(/^@*/, '');
  const entry = {
    id: `${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`,
    name: cleanName.slice(0, 80),
    college: String(college || '').trim().slice(0, 100),
    instagram: cleanHandle ? `@${cleanHandle.slice(0, 58)}` : '',
    followed: Boolean(followed),
    gameScore: gameScore !== null && gameScore !== '' && Number.isFinite(Number(gameScore)) ? Number(gameScore) : null,
    notes: String(notes || '').trim().slice(0, 240),
    createdAt: new Date().toISOString()
  };
  const list = [entry, ...loadVisitors()];
  persist(list);

  // Best-effort background sync to server if online
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    fetch('/api/visitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    }).catch(() => {});
  }
  return entry;
}

export function upsertVisitor({ name, college = '', instagram = '', followed = false, gameScore = null, notes = '' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const list = loadVisitors();
  const existingIdx = list.findIndex(v => v.name.toLowerCase() === cleanName.toLowerCase());
  if (existingIdx >= 0 && cleanName.toLowerCase() !== 'visitor') {
    const prev = list[existingIdx];
    const cleanHandle = String(instagram || '').trim().replace(/^@*/, '');
    const mergedNotes = [prev.notes, String(notes || '').trim()].filter(Boolean)
      .filter((v, i, arr) => arr.indexOf(v) === i).join(' | ').slice(0, 240);
    const updated = {
      ...prev,
      college: String(college || '').trim().slice(0, 100) || prev.college,
      instagram: cleanHandle ? `@${cleanHandle.slice(0, 58)}` : prev.instagram,
      followed: Boolean(followed || prev.followed),
      notes: mergedNotes
    };
    list[existingIdx] = updated;
    persist(list);
    return updated;
  }
  return addVisitor({ name: cleanName, college, instagram, followed, gameScore, notes });
}

export function toggleFollowed(id) {
  const list = loadVisitors().map(v => v.id === id ? { ...v, followed: !v.followed } : v);
  persist(list);
  return list;
}

export function deleteVisitor(id) {
  const list = loadVisitors().filter(v => v.id !== id);
  persist(list);
  return list;
}

export function getVisitorStats(list = loadVisitors()) {
  const total = list.length;
  const followers = list.filter(v => v.followed).length;
  const scored = list.filter(v => typeof v.gameScore === 'number');
  const topScore = scored.length ? Math.max(...scored.map(v => v.gameScore)) : 0;
  return { total, followers, topScore };
}

export function exportVisitorsCSV(list = loadVisitors()) {
  const escape = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['Name', 'College/Dept', 'Instagram', 'Followed', 'Game Score', 'Notes', 'Timestamp'];
  const rows = list.map(v => [
    v.name,
    v.college,
    v.instagram,
    v.followed ? 'Yes' : 'No',
    v.gameScore ?? '',
    v.notes,
    v.createdAt
  ].map(escape).join(','));
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rusty-xenith-visitors-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
