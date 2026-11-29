export function characterClass(ranges) {
  const codePointEscape = (point) => `\\u{${point.toString(16)}}`;
  const body = ranges.map(([first, last]) =>
    first === last
      ? codePointEscape(first)
      : `${codePointEscape(first)}-${codePointEscape(last)}`,
  );
  return `[${body.join("")}]`;
}

function codePoints(text = "") {
  return Array.from(text, (char) => char.codePointAt(0)).filter(
    (point) => point !== undefined,
  );
}

export function withCharacters(ranges, { add = "", remove = "" }) {
  const result = [...ranges];
  for (const point of codePoints(add)) {
    if (!result.some(([first, last]) => first <= point && point <= last)) {
      result.push([point, point]);
    }
  }
  for (const point of codePoints(remove)) {
    const index = result.findIndex(
      ([first, last]) => first <= point && point <= last,
    );
    if (index < 0) continue;
    const [first, last] = result[index];
    const pieces = [];
    if (first < point) pieces.push([first, point - 1]);
    if (point < last) pieces.push([point + 1, last]);
    result.splice(index, 1, ...pieces);
  }
  return result.sort(([a], [b]) => a - b);
}

export function identifierTable(start, continuation) {
  const kinds = new Uint8Array(0x110000);
  for (const [first, last] of continuation) kinds.fill(1, first, last + 1);
  for (const [first, last] of start) kinds.fill(2, first, last + 1);
  const rows = [];
  const ascii = kinds.slice(0, 128);
  let first = ascii.length;
  for (let point = first + 1; point <= kinds.length; point++) {
    if (kinds[point] === kinds[first]) continue;
    if (kinds[first]) rows.push([first, point - 1, kinds[first]]);
    first = point;
  }
  return { ascii, ranges: rows };
}
