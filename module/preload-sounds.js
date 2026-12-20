/**
 * Automated Animations (and PSFX) do not preload sounds, so the first time an
 * animation plays its sound has to be fetched first, which makes it start late.
 * Once the world is ready, quietly preload every sound used by the
 * Automated Animations entries into Sequencer's cache, a few files at a time.
 */
const MENUS = ["melee", "range", "ontoken", "templatefx", "aura", "preset", "aefx"]
const AUDIO = /\.(ogg|wav|mp3|flac|m4a|webm)$/i
const BATCH_SIZE = 8

// Sounds that macro-only entries play from inside their macro. Automated
// Animations does not play (or know about) these, so list them here.
const MACRO_SOUNDS = {
  "Sudden Charge": ["psfx.weapon-swooshes.light.v1.group03"],
  "Brain Response": ["psfx.cantrips.mind-sliver.v1"],
}

function collectSoundFiles() {
  const files = new Set()
  const walk = (obj) => {
    if (!obj || typeof obj !== "object") return
    if (obj.sound?.enable && typeof obj.sound.file === "string" && obj.sound.file)
      files.add(obj.sound.file)
    if (obj.macro?.enable && typeof obj.macro.name === "string") {
      for (const [macro, keys] of Object.entries(MACRO_SOUNDS))
        if (obj.macro.name.endsWith(`.${macro}`)) keys.forEach((k) => files.add(k))
    }
    for (const value of Object.values(obj)) if (value && typeof value === "object") walk(value)
  }
  for (const menu of MENUS) {
    const key = `autoanimations.aaAutorec-${menu}`
    if (!game.settings.settings.has(key)) continue
    for (const entry of game.settings.get("autoanimations", `aaAutorec-${menu}`) ?? [])
      walk(entry)
  }
  return [...files]
}

export async function preloadAnimationSounds() {
  try {
    if (!game.modules.get("sequencer")?.active || !globalThis.Sequencer?.Preloader) return
    const files = collectSoundFiles().filter(
      (f) => Sequencer.Database.entryExists(f) || AUDIO.test(f)
    )
    for (let i = 0; i < files.length; i += BATCH_SIZE)
      await Sequencer.Preloader.preload(files.slice(i, i + BATCH_SIZE), false)
    console.log(`PF2e Animations | Preloaded ${files.length} animation sounds`)
  } catch (err) {
    console.warn("PF2e Animations | Could not preload animation sounds", err)
  }
}

// Wait a moment so the preload does not compete with the world loading.
Hooks.once("ready", () => setTimeout(preloadAnimationSounds, 5000))
