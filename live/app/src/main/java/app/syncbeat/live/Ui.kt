package app.syncbeat.live

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView

/**
 * Hand-rolled view kit (no Compose/AppCompat in this build): rounded cards,
 * gradient heroes, chips, stat tiles and a bottom navigation bar.
 */
class Ui(private val activity: Activity) {

    private val density = activity.resources.displayMetrics.density

    fun dp(value: Int): Int = (value * density).toInt()

    /* ------------------------------------------------------------- surfaces */

    fun fill(fill: Int, radiusDp: Int, stroke: Int? = Theme.STROKE, strokeDp: Int = 1): GradientDrawable {
        val drawable = GradientDrawable()
        drawable.shape = GradientDrawable.RECTANGLE
        drawable.cornerRadius = dp(radiusDp).toFloat()
        drawable.setColor(fill)
        if (stroke != null) drawable.setStroke(dp(strokeDp), stroke)
        return drawable
    }

    fun gradient(colors: IntArray, radiusDp: Int, angle: GradientDrawable.Orientation = GradientDrawable.Orientation.TL_BR): GradientDrawable {
        val drawable = GradientDrawable(angle, colors)
        drawable.cornerRadius = dp(radiusDp).toFloat()
        drawable.setStroke(dp(1), Theme.STROKE)
        return drawable
    }

    fun oval(fill: Int): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(fill)
    }

    private fun press(content: android.graphics.drawable.Drawable): RippleDrawable =
        RippleDrawable(ColorStateList.valueOf(0x26FFFFFF), content, null)

    /* ---------------------------------------------------------------- type */

    fun text(
        value: CharSequence,
        size: Float = 14f,
        color: Int = Theme.TEXT,
        bold: Boolean = false,
        mono: Boolean = false,
        lines: Int = Int.MAX_VALUE
    ): TextView = TextView(activity).apply {
        text = value
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        if (mono) typeface = Typeface.MONOSPACE
        maxLines = lines
        ellipsize = if (lines == Int.MAX_VALUE) null else android.text.TextUtils.TruncateAt.END
    }

    fun overline(value: String): TextView = text(value.uppercase(), 10.5f, Theme.FAINT, true).apply {
        letterSpacing = 0.16f
        setPadding(0, dp(18), 0, dp(8))
    }

    fun title(value: String, size: Float = 25f): TextView = text(value, size, Theme.TEXT, true).apply {
        letterSpacing = -0.02f
    }

    fun caption(value: String): TextView = text(value, 12.5f, Theme.MUTED).apply {
        setLineSpacing(dp(4).toFloat(), 1f)
        setPadding(0, dp(6), 0, dp(2))
    }

    /* ------------------------------------------------------------ containers */

    fun column(paddingTopDp: Int = 0, paddingBottomDp: Int = 0): LinearLayout =
        LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            clipToPadding = false
            if (paddingTopDp > 0 || paddingBottomDp > 0) {
                setPadding(dp(18), dp(paddingTopDp), dp(18), dp(paddingBottomDp))
            }
        }

    fun row(gravity: Int = Gravity.CENTER_VERTICAL): LinearLayout = LinearLayout(activity).apply {
        orientation = LinearLayout.HORIZONTAL
        this.gravity = gravity
    }

    fun card(paddingDp: Int = 16, radiusDp: Int = 22, fill: Int = Theme.SURFACE): LinearLayout =
        LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            background = fill(fill, radiusDp)
            setPadding(dp(paddingDp), dp(paddingDp), dp(paddingDp), dp(paddingDp))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).also { it.topMargin = dp(12) }
        }

    fun heroCard(colors: IntArray = Theme.HERO, paddingDp: Int = 20): LinearLayout =
        LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            background = gradient(colors, 26)
            setPadding(dp(paddingDp), dp(paddingDp), dp(paddingDp), dp(paddingDp))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).also { it.topMargin = dp(12) }
        }

    fun block(view: View, topMarginDp: Int = 12): View {
        view.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).also { it.topMargin = dp(topMarginDp) }
        return view
    }

    fun space(heightDp: Int): View = View(activity).apply {
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp))
    }

    fun divider(): View = View(activity).apply {
        setBackgroundColor(Theme.STROKE)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(1)
        ).also { it.topMargin = dp(14); it.bottomMargin = dp(4) }
    }

    /* -------------------------------------------------------------- controls */

    fun actionButton(
        value: String,
        filled: Boolean = true,
        wide: Boolean = true,
        onClick: () -> Unit
    ): TextView = TextView(activity).apply {
        text = value
        textSize = 15f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        gravity = Gravity.CENTER
        setTextColor(if (filled) Theme.ACCENT_INK else Theme.TEXT)
        background = press(
            if (filled) fill(Theme.ACCENT, 16, null) else fill(Theme.SURFACE_HIGH, 16)
        )
        setPadding(dp(18), dp(15), dp(18), dp(15))
        isClickable = true
        isFocusable = true
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(
            if (wide) LinearLayout.LayoutParams.MATCH_PARENT else LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).also { it.topMargin = dp(10) }
    }

    fun chip(value: String, active: Boolean = false, onClick: () -> Unit): TextView = TextView(activity).apply {
        text = value
        textSize = 12.5f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        gravity = Gravity.CENTER
        setTextColor(if (active) Theme.ACCENT_INK else Theme.MUTED)
        background = press(
            if (active) fill(Theme.ACCENT, 999, null) else fill(Theme.SURFACE_HIGH, 999)
        )
        setPadding(dp(14), dp(9), dp(14), dp(9))
        isClickable = true
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).also { it.marginEnd = dp(8) }
    }

    fun glyphButton(glyph: String, sizeDp: Int, filled: Boolean = false, onClick: () -> Unit): TextView =
        TextView(activity).apply {
            text = glyph
            textSize = (sizeDp / 3).toFloat()
            gravity = Gravity.CENTER
            setTextColor(if (filled) Theme.ACCENT_INK else Theme.TEXT)
            background = press(
                if (filled) fill(Theme.ACCENT, 999, null) else fill(Theme.SURFACE_HIGH, 999)
            )
            isClickable = true
            setOnClickListener { onClick() }
            layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
        }

    fun badge(value: String, sizeDp: Int, fillColor: Int, textColor: Int): TextView = TextView(activity).apply {
        text = value
        textSize = (sizeDp / 3.4f)
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        gravity = Gravity.CENTER
        setTextColor(textColor)
        background = oval(fillColor)
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
    }

    fun slider(max: Int, initial: Int, onChange: (Int) -> Unit): SeekBar = SeekBar(activity).apply {
        this.max = max
        progress = initial.coerceIn(0, max)
        progressTintList = ColorStateList.valueOf(Theme.ACCENT)
        progressBackgroundTintList = ColorStateList.valueOf(Theme.SURFACE_HIGH)
        thumbTintList = ColorStateList.valueOf(Theme.ACCENT)
        setPadding(0, dp(6), 0, dp(6))
        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar?, value: Int, fromUser: Boolean) {
                if (fromUser) onChange(value)
            }

            override fun onStartTrackingTouch(bar: SeekBar?) {}
            override fun onStopTrackingTouch(bar: SeekBar?) {}
        })
    }

    /* ----------------------------------------------------------------- rows */

    fun navRow(glyph: String, title: String, subtitle: String, onClick: () -> Unit): LinearLayout =
        LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = press(fill(Theme.SURFACE, 20))
            setPadding(dp(14), dp(14), dp(14), dp(14))
            isClickable = true
            setOnClickListener { onClick() }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).also { it.topMargin = dp(10) }

            addView(badge(glyph, 38, Theme.ACCENT_SOFT, Theme.ACCENT))

            val column = column()
            column.setPadding(dp(12), 0, dp(8), 0)
            column.addView(text(title, 15f, Theme.TEXT, true))
            if (subtitle.isNotEmpty()) column.addView(text(subtitle, 12f, Theme.MUTED, lines = 2))
            addView(
                column,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            )
            addView(text("›", 20f, Theme.FAINT))
        }

    fun statTile(value: String, label: String): LinearLayout = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        background = fill(Theme.SURFACE, 18)
        setPadding(dp(14), dp(14), dp(14), dp(14))
        addView(text(value, 18f, Theme.TEXT, true, mono = true))
        addView(text(label.uppercase(), 9.5f, Theme.FAINT, true).apply {
            letterSpacing = 0.12f
            setPadding(0, dp(4), 0, 0)
        })
    }
}
