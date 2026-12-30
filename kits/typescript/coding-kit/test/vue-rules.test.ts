import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { defineCodingKitConfig } from "../src/oxlint/index.ts";

const dir = mkdtempSync(path.join(tmpdir(), "coding-kit-vue-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const options = (body: string): string => `<script>\nexport default {\n${body}\n};\n</script>\n`;
const setup = (body: string): string => `<script setup lang="ts">\n${body}\n</script>\n`;

/** One mistake for each `vue/*` rule that the kit turns on. The rules about `computed` need its import, which Nuxt code leaves out. */
const PLANTED: Readonly<Record<string, string>> = {
  "no-arrow-functions-in-watch": options("watch: { id: () => load() }"),
  "no-async-in-computed-properties": setup(
    'import { computed } from "vue";\nconst user = computed(async () => await load());',
  ),
  "no-computed-properties-in-data": options(
    "data() { return { size: this.total }; },\ncomputed: { total() { return 1; } }",
  ),
  "no-deprecated-delete-set": setup('import { set } from "vue";\nset(state, "id", 1);'),
  "no-deprecated-destroyed-lifecycle": options("destroyed() { stop(); }"),
  "no-deprecated-events-api": options('mounted() { this.$on("save", save); }'),
  "no-deprecated-model-definition": options('model: { prop: "open", event: "change" }'),
  "no-deprecated-props-default-this": options("props: { id: { type: String, default() { return this.name; } } }"),
  "no-deprecated-vue-config-keycodes": 'import Vue from "vue";\nVue.config.keyCodes = { enter: 13 };\n',
  "no-dupe-keys": options("props: { id: String },\ndata() { return { id: 1 }; }"),
  "no-expose-after-await": options("async setup(props, { expose }) { await load(); expose({ id: 1 }); }"),
  "no-lifecycle-after-await": options("async setup() { await load(); onMounted(() => start()); }").replace(
    "<script>",
    '<script>\nimport { onMounted } from "vue";',
  ),
  "no-multiple-slot-args": options("render(h) { return this.$slots.default(one, two); }"),
  "no-reserved-keys": options("data() { return { $el: 1 }; }"),
  "no-reserved-props": setup("defineProps<{ ref: string }>();"),
  "no-shared-component-data": options("data: { count: 0 }"),
  "no-side-effects-in-computed-properties": setup(
    'import { computed, ref } from "vue";\nconst list = ref([3, 1]);\nconst sorted = computed(() => list.value.sort());',
  ),
  "no-this-in-before-route-enter": options("beforeRouteEnter() { this.load(); }"),
  "no-watch-after-await": options("async setup() { await load(); watch(id, () => load()); }").replace(
    "<script>",
    '<script>\nimport { watch } from "vue";',
  ),
  "prefer-import-from-vue": 'import { ref } from "@vue/reactivity";\nexport const id = ref(1);\n',
  "require-default-export": "<script>\nconst id = 1;\n</script>\n",
  "require-prop-type-constructor": options('props: { id: "String" }'),
  "require-render-return": options("render() { h('p'); }"),
  "require-slots-as-functions": options("render() { return this.$slots.default.length; }"),
  "require-typed-ref": setup("const user = ref();"),
  "return-in-computed-property": setup('import { computed } from "vue";\nconst total = computed(() => { count(); });'),
  "return-in-emits-validator": options("emits: { save(id) { check(id); } }"),
  "valid-next-tick": options("mounted() { this.$nextTick; }"),
};

const GOOD: Readonly<Record<string, string>> = {
  "GoodSetup.vue": `<script lang="ts">
export const SIZES = ["s", "m"];
</script>
<script setup lang="ts">
const { title, kind = "info" } = defineProps<{ title: string; kind?: "info" | "error" }>();
const emit = defineEmits<{ close: [id: string] }>();
const open = defineModel<boolean>("open", { default: true });
const list = ref<number[]>([]);
const sorted = computed(() => list.value.toSorted());
defineExpose({ open, sorted });
const user = shallowRef<User | undefined>();
watch(() => title, async (next) => {
  user.value = await load(next);
  await nextTick();
});
onMounted(() => emit("close", kind));
await useFetch("/api/items");
</script>
<template><p>{{ title }}</p></template>
`,
  "GoodOptions.vue": options(
    'props: { id: { type: String, required: true } },\nemits: { save: (id) => id !== "" },\ndata() { return { count: 0 }; },\ncomputed: { next() { return this.count + 1; } },\nwatch: { id(next) { this.load(next); } },\nunmounted() { this.stop(); }',
  ),
};

const fileOf = (rule: string): string =>
  `${rule}/${PLANTED[rule]?.startsWith("<script") === true ? "Planted.vue" : "planted.ts"}`;

describe("Oxlint's vue rules", () => {
  const { rules = {} } = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "vue" });
  const isOn = (level: unknown): boolean => level !== "off" && level !== undefined;
  const on = Object.entries(rules).filter(([name, level]) => name.startsWith("vue/") && isOn(level));

  it("has a planted mistake for each rule that is on", () => {
    expect(Object.keys(PLANTED).toSorted()).toEqual(on.map(([name]) => name.slice("vue/".length)).toSorted());
  });

  it("reports each planted mistake, and nothing in good components", () => {
    const files = {
      ...GOOD,
      ...Object.fromEntries(Object.entries(PLANTED).map(([rule, code]) => [fileOf(rule), code])),
    };
    for (const [file, code] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), code);
    }
    const config = path.join(dir, ".oxlintrc.json");
    writeFileSync(
      config,
      JSON.stringify({ plugins: ["vue"], categories: { correctness: "off" }, rules: Object.fromEntries(on) }),
    );
    const bin = path.resolve(import.meta.dirname, "../node_modules/.bin/oxlint");
    const { stdout } = spawnSync(bin, ["-c", config, "-f", "json", "."], { cwd: dir, encoding: "utf8" });
    const { diagnostics } = JSON.parse(stdout) as {
      readonly diagnostics: readonly { readonly code: string; readonly filename: string }[];
    };
    const found = diagnostics.map(({ code, filename }) => `${filename} ${/\((.+)\)/.exec(code)?.[1] ?? code}`);
    expect(Object.keys(PLANTED).filter((rule) => !found.includes(`${fileOf(rule)} ${rule}`))).toEqual([]);
    expect(found.filter((line) => line.startsWith("Good"))).toEqual([]);
  });
});
