/**
 * Prompt-section text provider for the always-on ruleset.
 *
 * The host evaluates `PromptSection.text` once per assembly with an
 * `AssembleContext` that carries only an opaque scope, so the section cannot
 * look the session up itself — it must delegate to {@link resolveMode} through
 * this factory. Keeping the closure here (rather than inline in `index.js`)
 * makes the resolution testable without mounting a host.
 *
 * @module section-text
 */

import { resolveMode } from './mode-inherit.js'

/**
 * Build the section's dynamic text.
 *
 * @param {object} options - wiring.
 * @param {{ peek(key: string): string | undefined, modeFor(key: string, fallback: string): string }} options.store - session overrides.
 * @param {{ sessionIdOf(scope?: object): string | undefined, agentTypeOf(scope?: object): string | undefined }} options.registry - scope bindings.
 * @param {(scope: object) => object[]} options.chainOf - `scopeChainOf` from the host.
 * @param {() => string} options.fallback - the configured default level.
 * @param {() => string | undefined} options.matcherPattern - upstream's subagent matcher.
 * @param {(mode: string) => string} options.instructions - the upstream ruleset builder.
 * @returns {(context?: { scope?: object }) => string} the section text provider.
 */
export function createSectionText({ store, registry, chainOf, fallback, matcherPattern, instructions }) {
  return context => {
    const mode = resolveMode({
      store,
      registry,
      chainOf,
      scope: context?.scope,
      fallback: fallback(),
      matcherPattern: matcherPattern(),
    })
    if (mode === 'off') return ''
    return instructions(mode)
  }
}
