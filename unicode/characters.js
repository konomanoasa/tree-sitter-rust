import data from "./properties.json" with { type: "json" };
import { withCharacters } from "./ranges.js";

export const unicodeVersion = data.version;
export const patternWhiteSpace = data.properties.Pattern_White_Space;

export const identifierStart = withCharacters(data.properties.XID_Start, {
  add: "_",
});
export const identifierContinue = data.properties.XID_Continue;
