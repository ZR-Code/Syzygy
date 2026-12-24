// Hand-made runs for testing the verdict rules.
const table = (e = {}) => ({ ins: 0, del: 0, upd: 0, touched: 0, sums: {}, rows: {}, insRows: [], delRows: [], updRows: [], ...e });
export const rows = (...list) => table({ ins: list.length, insRows: list });
export const updated = (sums, upd = 1) => table({ upd, sums });
export const run = (statuses, effect) => ({ replies: statuses.map((status) => ({ status })), effect });
export const runs = ({ once, twice, together }) => ({
  once: [1, 2, 3].map(() => once), twice: [1, 2, 3].map(() => twice), together,
});
