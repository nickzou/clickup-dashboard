// Summary of a run of rates (one per bar): their mean, standard deviation
// and least-squares slope per step. Nulls (nothing planned) are skipped;
// the slope still measures steps by position, so gaps don't squeeze it.
export type TrendStats = {
	n: number;
	mean: number;
	sd: number | null;
	slope: number | null;
};

export function trendOf(rates: (number | null)[]): TrendStats | null {
	const pts = rates.flatMap((y, x) => (y === null ? [] : [{ x, y }]));
	const n = pts.length;
	if (n === 0) return null;
	const mean = pts.reduce((s, p) => s + p.y, 0) / n;
	// Sample SD: the bars are a sample of how days (or weeks) tend to go.
	const sd =
		n >= 2
			? Math.sqrt(pts.reduce((s, p) => s + (p.y - mean) ** 2, 0) / (n - 1))
			: null;
	let slope: number | null = null;
	if (n >= 3) {
		const mx = pts.reduce((s, p) => s + p.x, 0) / n;
		const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
		const sxy = pts.reduce((s, p) => s + (p.x - mx) * (p.y - mean), 0);
		slope = sxx > 0 ? sxy / sxx : null;
	}
	return { n, mean, sd, slope };
}
