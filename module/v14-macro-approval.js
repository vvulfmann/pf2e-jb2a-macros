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
 * script are identical to the shipped macro.
 *
 * Some entries run a PF2e system macro instead (Raise a Shield, Treat Wounds).
 * Sequencer copies those too, so unmodified copies of the system's macros are
 * treated the same way. Macros from any other source are untouched and still
 * follow Foundry's normal rules.
 */
const MODULE_PACK = "pf2e-jb2a-macros.Macros"
// Packs whose unmodified macro copies may run without approval.
const TRUSTED_PACKS = [MODULE_PACK, "pf2e.action-macros", "pf2e.pf2e-macros"]
const RESERVED = ["speaker", "actor", "token", "character", "scope"]
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

function isBundledMacro(macro) {
  return macro?.pack === MODULE_PACK && macro.type === "script"
}

/**
 * Returns the script to run when `macro` is this module's pack document or an
 * unmodified copy of a macro in a trusted pack, otherwise null. The returned
 * string is the shipped command, read once here, so a copy edited after this
 * check cannot change what runs. Any lookup failure returns null and Foundry's
 * own execute takes over.
 */
async function getBundledCommand(macro) {
  try {
    if (macro?.type !== "script") return null
    if (isBundledMacro(macro)) return macro.command
    if (macro.pack) return null
    for (const packId of TRUSTED_PACKS) {
      const pack = game.packs.get(packId)
      if (!pack) continue
      // Match by id, or by name in case the copy did not keep its id.
      const index = await pack.getIndex()
      const entry =
        (macro.id && index.get(macro.id)) ||
        index.find((i) => i.name === macro.name)
      if (!entry) continue
      const original = await pack.getDocument(entry._id)
      if (
        original?.type === "script" &&
        original.name === macro.name &&
        original.command === macro.command
      )
        return original.command
    }
    return null
  } catch (err) {
    console.warn("PF2e Animations | Could not look up bundled macro", err)
    return null
  }
}

function runBundledScript(macro, command, scope = {}) {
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
    const fn = new AsyncFunction(...RESERVED, ...names, `{${command}\n}`)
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
      this.testUserPermission(game.user, "LIMITED")
    ) {
      const command = await getBundledCommand(this)
      if (command != null) return runBundledScript(this, command, scope)
    }
    return execute.call(this, scope, options)
  }
})
