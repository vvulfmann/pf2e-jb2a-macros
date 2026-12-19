/**
 * Foundry v14.371 requires script macros to be "approved" before any user but
 * their author can run them. The macros in this module's compendium have no
 * real author (build/pack.mjs stamps a placeholder id), so Foundry never treats
 * them as approved and Sequencer / Automated Animations get
 * `Macro "X" must be approved by a Gamemaster before you can execute it.`
 *
 * These macros ship inside this module, so treat them as approved. Only this
 * module's own pack (and copies that keep its placeholder author) are affected.
 */
const MODULE_PACK = "pf2e-jb2a-macros.Macros"
const PLACEHOLDER_AUTHOR = "xpf2eanimationsx"

function isBundledMacro(macro) {
  if (!macro) return false
  if (macro.pack === MODULE_PACK) return true
  // Copies made with `new Macro(macro.toObject())` lose `pack` but keep the author.
  return macro._source?.author === PLACEHOLDER_AUTHOR
}

Hooks.once("init", () => {
  const MacroDoc = foundry.documents?.Macro ?? CONFIG.Macro?.documentClass
  const proto = MacroDoc?.prototype
  if (!proto) return

  // `isApproved` is a getter on newer Foundry versions; it does not exist before 14.
  let owner = proto
  let descriptor
  while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, "isApproved")))
    owner = Object.getPrototypeOf(owner)

  if (descriptor?.get) {
    Object.defineProperty(proto, "isApproved", {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        return isBundledMacro(this) || descriptor.get.call(this)
      },
    })
  }

  const canUserExecute = proto.canUserExecute
  if (typeof canUserExecute === "function") {
    proto.canUserExecute = function (user) {
      if (canUserExecute.call(this, user)) return true
      // Still require the user's role to allow script macros at all.
      return (
        isBundledMacro(this) && this.type === "script" && !!user?.can?.("MACRO_SCRIPT")
      )
    }
  }
})
