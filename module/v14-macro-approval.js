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
 * Foundry does, instead of going through Foundry's approval gate. Sequencer
 * (which Automated Animations uses) does not run the compendium document
 * itself but a copy made with `new Macro(macroData)`, which has no `pack`; such
 * a copy only counts when its id exists in this pack and its name, type and
 * script are identical to the shipped macro. Macros from any other source are
 * untouched and still follow Foundry's normal rules.
 */
const MODULE_PACK = "pf2e-jb2a-macros.Macros"
const RESERVED = ["speaker", "actor", "token", "character", "scope"]
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

function isBundledMacro(macro) {
  return macro?.pack === MODULE_PACK && macro.type === "script"
}

/** True for the pack document itself or an unmodified copy of it. */
async function isBundledMacroOrCopy(macro) {
  if (macro?.type !== "script") return false
  if (isBundledMacro(macro)) return true
  if (macro.pack) return false
  const pack = game.packs.get(MODULE_PACK)
  if (!pack) return false
  // Match by id, or by name in case the copy did not keep its id.
  const index = await pack.getIndex()
  const entry =
    (macro.id && index.get(macro.id)) ||
    index.find((i) => i.name === macro.name)
  if (!entry) return false
  const original = await pack.getDocument(entry._id)
  return (
    !!original &&
    original.type === "script" &&
    original.name === macro.name &&
    original.command === macro.command
  )
}

function runBundledScript(macro, scope = {}) {
  // Context keys are Foundry's script parameters; whatever is left is the
  // macro's scope (some macros, e.g. Summon Anything, treat an empty scope as
  // a manual run).
  const { speaker: givenSpeaker, actor: givenActor, token: givenToken, character: givenCharacter, ...rest } = scope

  // Resolve like Foundry does: a supplied token wins over the speaker's actor.
  let token = givenToken ?? null
  let actor = givenActor ?? token?.actor ?? null
  const speaker =
    givenSpeaker ?? ChatMessage.implementation.getSpeaker({ actor, token })
  actor ??= game.actors.get(speaker.actor) ?? null
  if (!token && canvas.ready) token = canvas.tokens.get(speaker.token) ?? null
  const character = givenCharacter ?? game.user.character

  // Extra scope values (Sequencer passes `args`) become named parameters.
  // Most bundled macros read a bare `args`, so it is always defined.
  const names = Object.keys(rest).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k))
  const values = names.map((k) => rest[k])
  if (!names.includes("args")) {
    names.push("args")
    values.push([])
  }

  try {
    const fn = new AsyncFunction(...RESERVED, ...names, `{${macro.command}\n}`)
    // Not awaited: runtime rejections reach the caller, as with Foundry's own runner.
    return fn.call(macro, speaker, actor, token, character, rest, ...values)
  } catch (err) {
    ui.notifications.error(
      "There was an error in your macro syntax. See the console (F12) for details"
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
  proto.execute = async function (scope = {}, options = {}) {
    // Skip only the approval step: the user still needs the script-macro
    // permission and access to the macro, otherwise Foundry handles the denial.
    if (
      game.user.can("MACRO_SCRIPT") &&
      this.testUserPermission(game.user, "LIMITED") &&
      (await isBundledMacroOrCopy(this))
    )
      return runBundledScript(this, scope)
    return execute.call(this, scope, options)
  }
})
