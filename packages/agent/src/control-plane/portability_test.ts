/**
 * Tests that the contract is what it says: portable.
 *
 * The folder's one promise to the systems that read agents through it is
 * "copy it as it is". These checks keep that true without anyone remembering:
 * no runtime-specific API, no package import, no import from outside the
 * folder, and only TypeScript a Node or a bundler can strip.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fromFileUrl, join, relative } from "https://deno.land/std@0.224.0/path/mod.ts";

const ROOT = fromFileUrl(new URL(".", import.meta.url));
const DECODER = new TextDecoder();

/** Every `.ts` file in the folder that is not a test or test support. */
function sources(dir = ROOT): string[] {
  const out: string[] = [];
  for (const entry of Deno.readDirSync(dir)) {
    const full = join(dir, entry.name);
    if (entry.isDirectory) {
      out.push(...sources(full));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")) {
      out.push(full);
    }
  }
  return out.sort().filter((f) => {
    const parts = relative(ROOT, f).split(/[\\/]/);
    return parts.length === 1 || (parts[0] !== "testing" && !parts[0]!.endsWith("_test"));
  });
}

const files = sources();

Deno.test("portability: the contract has sources to check, and they are where this test lives", () => {
  assert(files.length >= 10, `found ${files.length} sources`);
  assertEquals(files.every((f) => f.includes("control-plane")), true);
});

Deno.test("portability: no runtime-specific API in the contract's sources", () => {
  const forbidden = [
    /\bDeno\./,
    /\bprocess\./,
    /\brequire\(/,
    /\bBuffer\./,
    /\bglobalThis\./,
    /\b__dirname\b/,
    /\bimport\.meta\b/,
  ];
  for (const file of files) {
    const text = DECODER.decode(Deno.readFileSync(file));
    for (const pattern of forbidden) {
      assertEquals(pattern.test(text), false, `${relative(ROOT, file)} uses ${pattern}`);
    }
  }
});

Deno.test("portability: every import is relative and stays inside the folder", () => {
  for (const file of files) {
    const text = DECODER.decode(Deno.readFileSync(file));
    for (const match of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const specifier = match[1]!;
      assert(specifier.startsWith("./") || specifier.startsWith("../"), `${relative(ROOT, file)} imports "${specifier}"`);
      assertEquals(specifier.startsWith("npm:") || specifier.includes("://") || /^(@|[a-z][a-z0-9-]*\/)/.test(specifier), false, `${relative(ROOT, file)} imports a package or URL: "${specifier}"`);
      const target = pathResolve(file, specifier);
      assert(target.startsWith(ROOT), `${relative(ROOT, file)} imports outside the folder: "${specifier}"`);
      assert(Deno.statSync(target).isFile, `${relative(ROOT, file)} imports a missing file: "${specifier}"`);
    }
  }
});

Deno.test("portability: only syntax a Node or a bundler can strip (no enum, namespace or parameter property)", () => {
  for (const file of files) {
    const text = DECODER.decode(Deno.readFileSync(file));
    assertEquals(/^\s*(export\s+)?(const\s+)?enum\s/m.test(text), false, `${relative(ROOT, file)} declares an enum`);
    assertEquals(/^\s*(export\s+)?namespace\s/m.test(text), false, `${relative(ROOT, file)} declares a namespace`);
    assertEquals(/constructor\(\s*(private|public|protected|readonly)\s/m.test(text), false, `${relative(ROOT, file)} uses a parameter property`);
  }
});

/** Resolve a relative specifier the way Deno does for TypeScript: the file itself, or with `.ts`. */
function pathResolve(from: string, specifier: string): string {
  const base = join(from, "..", specifier);
  try {
    if (Deno.statSync(base).isFile) return base;
  } catch {
    // not a file without the extension
  }
  return `${base}.ts`;
}
