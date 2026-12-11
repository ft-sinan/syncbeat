package app.syncbeat.live

/** One palette for the whole app: deep night surfaces, mint accent, soft strokes. */
object Theme {
    val BG = 0xFF07080B.toInt()
    val BG_SOFT = 0xFF0B0E13.toInt()
    val SURFACE = 0xFF101319.toInt()
    val SURFACE_HIGH = 0xFF161A22.toInt()
    val STROKE = 0xFF1E2530.toInt()
    val TEXT = 0xFFF2F5F8.toInt()
    val MUTED = 0xFF9AA6B8.toInt()
    val FAINT = 0xFF66717F.toInt()
    val ACCENT = 0xFF37D39B.toInt()
    val ACCENT_INK = 0xFF04120C.toInt()
    val ACCENT_SOFT = 0xFF0E2B24.toInt()
    val LIME = 0xFFC6FF5C.toInt()
    val BLUE = 0xFF2BB6FF.toInt()
    val DANGER = 0xFFFF8080.toInt()

    /** Hero gradients, dark enough that white text always passes. */
    val HERO = intArrayOf(0xFF143129.toInt(), 0xFF0B1017.toInt())
    val HERO_COOL = intArrayOf(0xFF12293A.toInt(), 0xFF0A1016.toInt())
    val HERO_WARM = intArrayOf(0xFF2A2118.toInt(), 0xFF0B1017.toInt())
}
