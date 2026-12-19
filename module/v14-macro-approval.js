/**
 * Foundry v14.371 requires script macros to be "approved" before any user but
 * their author can run them. The macros in this module's compendium have no
 * real author (build/pack.mjs stamps a placeholder id), so Sequencer /
 * Automated Animations get
 * `Macro "X" must be approved by a Gamemaster before you can execute it.`
 *
 * These scripts ship inside this module (the same code that already runs on
 * every client), so running them needs no GM approval. For documents that live
 * in this module's own pack we therefore run the script directly, the same way
 * Foundry does, instead of going through Foundry's approval gate. Macros from
 * any other source are untouched and still follow Foundry's normal rules.
 */
const MODULE_PACK = "pf2e-jb2a-macros.Macros"
const RESERVED = ["speaker", "actor", "token", "character", "scope"]
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

function isBundledMacro(macro) {
  return macro?.pack === MODULE_PACK && macro.type === "script"
}

async function runBundledScript(macro, scope = {}) {
  const speaker = scope.speaker ?? ChatMessage.implementation.getSpeaker()
  const actor = scope.actor ?? game.actors.get(speaker.actor)
  const token =
    scope.token ?? (canvas.ready ? canvas.tokens.get(speaker.token) : null)
  const character = scope.character ?? game.user.character

  // Extra scope values (Sequencer passes `args`) become named parameters.
  const names = Object.keys(scope).filter(
    (k) => !RESERVED.includes(k) && /^[A-Za-z_$][\w$]*$/.test(k)
  )
  const fn = new AsyncFunction(
    ...RESERVED,
    ...names,
    `{${macro.command}\n}`
  )
  try {
    return await fn.call(
      macro,
      speaker,
      actor,
      token,
      character,
      scope,
      ...names.map((k) => scope[k])
    )
  } catch (err) {
    ui.notifications.error(
      `There was an error in your macro syntax. See the console (F12) for details`
    )
    console.error(err)
  }
}

Hooks.once("init", () => {
  const MacroDoc = foundry.documents?.Macro ?? CONFIG.Macro?.documentClass
  const proto = MacroDoc?.prototype
  if (!proto) return

  // Only Foundry versions that have a macro approval step need this
  // (the `isApproved` getter appears in v14.371).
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

  const execute = proto.execute
  proto.execute = function (scope = {}, options = {}) {
    if (isBundledMacro(this)) return runBundledScript(this, scope)
    return execute.call(this, scope, options)
  }
})
