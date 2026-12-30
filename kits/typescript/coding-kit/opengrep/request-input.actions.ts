"use server";
// Cases for request-input.yaml in a "use server" file of Next.js, where anyone can call each exported function.
import { rm } from "node:fs/promises";

export async function preview(url: string) {
  // ruleid: coding-kit.ssrf
  return fetch(url);
}

export const remove = async (id: string, name: string) => {
  // ruleid: coding-kit.path-traversal
  await rm(`/srv/files/${name}`);
  // ok: coding-kit.ssrf
  await fetch(`https://api.example.com/items/${id}`, { method: "DELETE" });
};

// Only this file calls it.
async function load(url: string) {
  // ok: coding-kit.ssrf
  return fetch(url);
}

export async function reload() {
  return load("https://api.example.com/items");
}
