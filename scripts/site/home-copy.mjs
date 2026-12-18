/**
 * @file home-copy — Share each language's headline between the hero, footer and checkout.
 * @module website/scripts/site
 */
import { readFileSync } from 'node:fs';

const loaded = new Map();

export function homeCopy(code) {
  if (!loaded.has(code)) {
    const path = new URL(`./home-copy/${code}.json`, import.meta.url);
    loaded.set(code, JSON.parse(readFileSync(path, 'utf8')));
  }
  return loaded.get(code);
}

export function tagline(code) {
  return homeCopy(code).hero.heading.replace(/[{}]/g, '');
}
