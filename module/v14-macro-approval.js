/**
 * Foundry v14.371 requires script macros to be "approved" before any user but
 * their author can run them. The macros in this module's compendium have no
 * real author (build/pack.mjs stamps a placeholder id), so Foundry never treats
 * them as approved and Sequencer / Automated Animations get
 * `Macro "X" must be approved by a Gamemaster before you can execute it.`
 *
 * These macros ship inside this module, so treat them as approved. Only the
 * documents that live in this module's own pack are affected; every other
 * authorization check (ownership, script-macro permission) is left to Foundry.
 */
const MODULE_PACK = "pf2e-jb2a-macros.Macros"

function isBundledMacro(macro) {
  return macro?.pack === MODULE_PACK
}

Hooks.once("init", () => {
  const MacroDoc = foundry.documents?.Macro ?? CONFIG.Macro?.documentClass
  const proto = MacroDoc?.prototype
  if (!proto) return

  // `isApproved` is a getter on Foundry v14.371+; older versions don't have it,
  // and nothing needs to change there.
  let owner = proto
  let descriptor
  while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, "isApproved")))
    owner = Object.getPrototypeOf(owner)
  if (!descriptor?.get) return

  Object.defineProperty(proto, "isApproved", {
    configurable: true,
    enumerable: descriptor.enumerable,
    get() {
      return isBundledMacro(this) || descriptor.get.call(this)
    },
  })
})
