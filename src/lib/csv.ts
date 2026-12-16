/**
 * Minimal CSV serialisation for admin exports.
 *
 * Cells are escaped to RFC 4180 and prefixed when they would otherwise be read
 * as a spreadsheet formula. An admin can type arbitrary text into a note, and a
 * value beginning `=`, `+`, `-` or `@` is executed by Excel and Sheets unless it
 * is defused.
 */
export function csvCell(value: unknown): string {
	let text = value === null || value === undefined ? '' : String(value);

	// Leading whitespace is ignored by spreadsheet formula parsers, so check
	// the first non-space character rather than only position zero.
	if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) {
		text = `'${text}`;
	}

	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise rows to CRLF-delimited CSV, including a trailing newline. */
export function toCsv(rows: readonly (readonly unknown[])[]): string {
	return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
