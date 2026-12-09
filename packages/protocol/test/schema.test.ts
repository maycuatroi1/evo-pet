import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { fullFormats } from "ajv-formats/dist/formats.js";
import { schemas } from "../src/index.ts";

const root = join(import.meta.dirname, "../../../protocol");
const schema = JSON.parse(readFileSync(join(root, "evo-pet-1.schema.json"), "utf8"));
const ajv = new Ajv2020({ strict: false, formats: fullFormats });
ajv.addSchema(schema);

for (const [def, zodSchema] of Object.entries(schemas)) {
  describe(def, () => {
    const dir = join(root, "fixtures", def);
    const validate = ajv.getSchema(`${schema.$id}#/$defs/${def}`)!;
    for (const name of readdirSync(dir).sort()) {
      it(`${name} agrees with the schema`, () => {
        const value = JSON.parse(readFileSync(join(dir, name), "utf8"));
        const expected = name.startsWith("valid-");
        assert.equal(validate(value), expected, "json schema");
        assert.equal(zodSchema.safeParse(value).success, expected, "zod");
      });
    }
  });
}
