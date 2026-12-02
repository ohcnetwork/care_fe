// CARE print library: shared page layout and components for Typst templates.
// 1 CSS px is 0.75pt, as when browsers print, so `px(14)` matches `text-sm`.
// Data reaches templates as JSON and is inserted as plain text: never `eval` it.

#let px(value) = value * 0.75pt

// The app passes the CAREUI palette through `sys.inputs.theme`; these defaults
// apply when a template is compiled outside the app.

#let _default-theme = (
  "gray-50": "#f9fafb",
  "gray-100": "#f3f4f6",
  "gray-200": "#e5e7eb",
  "gray-300": "#d1d5db",
  "gray-400": "#9ca3af",
  "gray-500": "#6b7280",
  "gray-600": "#4b5563",
  "gray-700": "#374151",
  "gray-800": "#1f2937",
  "gray-900": "#111827",
  "gray-950": "#030712",
  "neutral-50": "#fafafa",
  "neutral-100": "#f5f5f5",
  "neutral-200": "#e5e5e5",
  "neutral-300": "#d4d4d4",
  "neutral-950": "#0a0a0a",
  "red-600": "#dc2626",
  "red-50": "#fef2f2",
  "red-700": "#b91c1c",
  "yellow-200": "#fef08a",
  "yellow-600": "#ca8a04",
  "pink-50": "#fdf2f8",
  "pink-700": "#be185d",
  "green-100": "#dcfce7",
  "green-700": "#15803d",
)

#let _theme = {
  let input = sys.inputs.at("theme", default: none)
  let overrides = if input == none { (:) } else { json(bytes(input)) }
  _default-theme + overrides
}

/// A colour from the CAREUI palette, e.g. `palette("red", 600)`.
#let palette(name, shade) = rgb(_theme.at(name + "-" + str(shade)))

/// Shorthand for `palette("gray", shade)`, matching `text-gray-*` classes.
#let gray(shade) = palette("gray", shade)

// Light-theme semantic tokens (paper is always light).
#let foreground = palette("neutral", 950)
#let border-color = palette("neutral", 200)
#let soft-background = palette("neutral", 50)

#let text-size = (
  xs: px(12),
  sm: px(14),
  base: px(16),
  lg: px(18),
  xl: px(20),
  xxl: px(24),
)

#let fonts = ("Figtree",)
#let mono-fonts = ("Geist Mono",) + fonts

// Between A5 portrait (128mm between 10mm margins) and A4 (190mm).
#let _is-narrow(width) = width < 450pt

/// An image at most `max-width` wide and `max-height` tall, keeping its aspect
/// ratio; one limited by height is centred.
#let bounded-image(path, max-width: none, max-height: none) = layout(size => {
  let width = if max-width == none { size.width } else {
    calc.min(size.width, max-width)
  }
  let img = image(path, width: width)
  if max-height != none and measure(img).height > max-height {
    align(center, image(path, height: max-height))
  } else {
    img
  }
})

/// A patient UUID (29 squares a side) scans easily at this size on any paper.
#let qr-code(path) = image(path, width: px(80))

#let labelled(label, value) = [#text(weight: "semibold", label + ":") #value]

/// A value with smaller, muted lines below it (e.g. lot number, unit tax).
#let with-subtext(value, ..lines) = {
  let lines = lines.pos().filter(l => l != none)
  if lines.len() == 0 { return value }
  stack(
    spacing: px(2),
    value,
    ..lines.map(l => text(size: text-size.xs, fill: gray(500), l)),
  )
}

#let dashed-rule() = block(
  width: 100%,
  inset: (y: px(4)),
  line(length: 100%, stroke: (
    paint: gray(200),
    thickness: px(2),
    dash: "dashed",
  )),
)

/// Right-aligned "label  value" rows, like an invoice's totals. A row is
/// (label, value, muted?: bool, strong?: bool).
#let summary(rows, width: px(256)) = align(right, block(width: width, stack(
  spacing: px(8),
  ..rows.map(row => {
    let muted = row.at("muted", default: false)
    let strong = row.at("strong", default: false)
    set text(
      fill: if muted { gray(500) } else { gray(950) },
      weight: if strong { "semibold" } else { "regular" },
    )
    grid(
      columns: (1fr, auto),
      column-gutter: px(8),
      row.label, row.value,
    )
  }),
)))

#let _break-after = regex("[^-,;/)\\]@]*[-,;/)\\]@]?")

// A no-break space joins its words: it keeps a dose's number with its unit.
#let _word-or-space = regex("[\\S\\x{A0}]+|[\\s--\\x{A0}]+")

#let _break-word(word, width, style: (:)) = {
  let lines = ()
  let line = ""
  for piece in word.matches(_break-after).map(m => m.text).filter(p => p != "") {
    let units = if measure(text(..style, piece)).width > width { piece.clusters() } else { (piece,) }
    for unit in units {
      if line != "" and measure(text(..style, line + unit)).width > width {
        lines.push(line)
        line = unit
      } else {
        line += unit
      }
    }
  }
  lines.push(line)
  lines.join(linebreak())
}

#let _plain(body) = {
  if type(body) == str { return body }
  if type(body) != content { return "" }
  if body.func() == linebreak { return "\n" }
  if body.has("text") and type(body.text) == str { return body.text }
  let parts = if body.has("children") { body.children } else if body.has("body") {
    (body.body,)
  } else if body.has("child") { (body.child,) } else { () }
  parts.map(_plain).join(" ", default: "")
}

// Shorter words fit every column we print. The narrowest, the A5
// prescription's Duration, has about 40pt for 9pt text, and 7 average Figtree
// letters take about 33pt.
#let _min-long-word = 8

/// Breaks words wider than their cell, like CSS `overflow-wrap: anywhere`
/// (Typst can't: typst/typst#674). Uses line breaks, not zero-width spaces,
/// which PDF viewers drop characters next to when copying. Matches up to 100
/// words at a time: past ~500 show-rule matches in one paragraph, Typst fails
/// with "maximum grouping depth exceeded".
///
/// Only words of `_min-long-word` or more characters are measured, and text
/// without one is returned as is: measuring every word made large tables
/// several times slower and kept their layouts in Typst's cache, about 1 GB
/// per 1,000 rows.
#let fit-words(body) = {
  let long = _plain(body).split(regex("[\\s--\\x{A0}]+")).filter(w => w.clusters().len() >= _min-long-word)
  if long.len() == 0 { return body }

  // Plain text is rebuilt directly: a show rule costs more.
  let (style, string) = if type(body) == str { ((:), body) } else if (
    body.func() == text and type(body.text) == str
  ) {
    let style = body.fields()
    let string = style.remove("text")
    (style, string)
  } else { (none, none) }

  let fit(t, width, style: (:)) = {
    if t.trim() == "" or t.clusters().len() < _min-long-word or measure(text(..style, t)).width <= width {
      return t
    }
    t.split("\u{a0}").map(w => {
      if measure(text(..style, w)).width <= width { w } else { _break-word(w, width, style: style) }
    }).join(" ")
  }

  layout(size => {
    if style != none {
      if long.all(w => measure(text(..style, w)).width <= size.width) { return body }
      return text(..style, string.matches(_word-or-space).map(m => fit(m.text, size.width, style: style)).join())
    }
    show regex("\\S+(?:\\s+\\S+){0,99}"): words => context {
      words.text.matches(_word-or-space).map(m => fit(m.text, size.width)).join()
    }
    body
  })
}

// A task list's checkbox, drawn: Figtree has no ☐ or ☑.
#let _checkbox(checked) = box(
  width: 0.75em,
  height: 0.75em,
  baseline: 0.1em,
  stroke: 0.06em + gray(700),
  radius: 0.12em,
  if checked {
    let tick = 0.1em + gray(900)
    place(line(start: (18%, 52%), end: (42%, 76%), stroke: tick))
    place(line(start: (42%, 76%), end: (82%, 26%), stroke: tick))
  },
)

#let _rich-run(run) = {
  if run.kind == "break" { return linebreak() }
  let body = if "code" in run.marks { text(font: mono-fonts, run.text) } else { text(run.text) }
  if "bold" in run.marks { body = strong(body) }
  if "italic" in run.marks { body = emph(body) }
  if "underline" in run.marks { body = underline(body) }
  if "strike" in run.marks { body = strike(body) }
  if "highlight" in run.marks { body = highlight(fill: palette("yellow", 200), body) }
  if run.link != none and run.link != "" {
    body = link(run.link, if "underline" in run.marks { body } else { underline(body) })
  }
  body
}

#let _rich-blocks(nodes, lead: none) = {
  let parts = ()
  let lead-left = lead != none
  for node in nodes {
    let body = if node.kind == "paragraph" {
      node.runs.map(_rich-run).join()
    } else if node.kind == "heading" {
      let size = (1.4em, 1.25em, 1.1em).at(node.level - 1, default: 1em)
      text(size: size, weight: "semibold", node.runs.map(_rich-run).join())
    } else if node.kind == "list" {
      let bodies = node.items.map(item => _rich-blocks(item.blocks))
      if node.items.any(item => item.checked != none) {
        let marker(i, item) = if item.checked != none { _checkbox(item.checked) } else if node.ordered {
          [#(node.start + i).]
        } else { [•] }
        grid(
          columns: (auto, 1fr),
          column-gutter: 0.4em,
          row-gutter: px(4),
          ..node.items.enumerate().map(((i, item)) => (marker(i, item), bodies.at(i))).flatten(),
        )
      } else if node.ordered {
        enum(start: node.start, ..bodies)
      } else {
        // Typst's default second-level marker (‣) isn't in Figtree.
        list(marker: ([•], [–]), ..bodies)
      }
    } else if node.kind == "quote" {
      block(
        inset: (left: px(8)),
        stroke: (left: px(2) + gray(300)),
        text(fill: gray(600), _rich-blocks(node.blocks)),
      )
    } else if node.kind == "rule" {
      line(length: 100%, stroke: px(1) + border-color)
    }
    if lead-left {
      lead-left = false
      if node.kind == "paragraph" { body = [#lead #body] } else { parts.push(lead) }
    }
    parts.push(body)
  }
  if lead-left { parts.push(lead) }
  stack(spacing: px(6), ..parts)
}

/// `lead` (e.g. "Note:") goes before the first paragraph.
#let rich-text(blocks, lead: none) = fit-words(_rich-blocks(blocks, lead: lead))

/// Skips `auto` columns, where `fit-words` would split amounts like "6.00%".
#let fit-cells(columns, body) = {
  show table.cell: cell => {
    let spanned = range(cell.x, cell.x + cell.colspan)
    if spanned.all(x => columns.at(x) == auto) { return cell }
    let fitted = fit-words(cell.body)
    if fitted == cell.body { return cell }
    let inset = if type(cell.inset) == dictionary { cell.inset } else { (rest: cell.inset) }
    pad(..inset, if cell.align == auto { fitted } else { align(cell.align, fitted) })
  }
  body
}

/// A bordered table in the style of CAREUI's `Table`. `header` repeats on
/// every page; `header-align` defaults to centre; `empty` is shown without rows;
/// `outer` sets the outer border's sides and corner radius. Put free text in
/// `fr` columns: if the `auto` ones would take over 60% of the width, their
/// headers wrap, then their values, down to the longest word. A row stays on
/// one page unless it's taller than a page: kept whole, it would lose what runs
/// past the page.
#let data-table(
  columns: (),
  align: (),
  header: (),
  header-align: none,
  rows: (),
  empty: none,
  outer: (stroke: (:), radius: px(6)),
) = layout(size => {
  let n = columns.len()
  let header-align = if header-align == none {
    range(n).map(_ => center)
  } else { header-align }
  let line = px(1) + border-color
  let narrow = _is-narrow(size.width)
  let inset = if narrow { (x: px(4), y: px(6)) } else { (x: px(8), y: px(8)) }
  let font-size = if narrow { text-size.xs } else { text.size }

  let content-of(c) = if type(c) == content and c.func() == table.cell { c.body } else { c }
  // Measured rows must use the table's own text settings.
  let styled(body) = {
    set text(weight: "medium", fill: gray(950))
    set text(size: font-size) if narrow
    body
  }

  let sizes = columns
  if rows.len() > 0 and rows.all(r => r.len() == n) and columns.any(c => type(c) == fraction) {
    let width(c) = measure(text(size: font-size, weight: "medium", content-of(c))).width
    let longest-word(h) = if type(h) == str { calc.max(..h.split(" ").map(width)) } else { width(h) }
    let fit = range(n).map(i => if columns.at(i) != auto { none } else {
      calc.max(longest-word(header.at(i)), ..rows.map(r => width(r.at(i)))) + 2 * inset.x
    })
    let natural = range(n).map(i => if fit.at(i) == none { 0pt } else {
      calc.max(fit.at(i), width(header.at(i)) + 2 * inset.x)
    })
    let budget = 0.6 * size.width
    if natural.sum() > budget {
      let least = range(n).map(i => if fit.at(i) == none { none } else {
        calc.max(longest-word(header.at(i)), ..rows.map(r => longest-word(r.at(i)))) + 2 * inset.x
      })
      let cols = range(n).filter(i => fit.at(i) != none)
      let over = cols.map(i => fit.at(i)).sum() - budget
      let slack = cols.map(i => fit.at(i) - least.at(i)).sum()
      // Every column gives up the same share of what it can spare.
      let cut = if over <= 0pt or slack == 0pt { 0 } else { calc.min(1, over / slack) }
      sizes = range(n).map(i => if fit.at(i) == none { columns.at(i) } else {
        fit.at(i) - cut * (fit.at(i) - least.at(i))
      })
    }
  }

  let alone(..cells) = styled(fit-cells(columns, table(columns: sizes, inset: inset, ..cells)))
  // A cell needs about 37 lines to fill an A5 page: at least 185 characters at
  // 5 a line in the narrowest column. Rows with no cell over 150 (a line break
  // counts as 5), and no more than 8 rows, are never measured.
  let long(cells) = cells.len() > 8 * n or cells.any(c => {
    let plain = if type(c) == str { c } else { _plain(content-of(c)) }
    plain.len() + 5 * plain.matches("\n").len() > 150
  })
  let breakable(c) = if type(c) == content and c.func() == table.cell {
    let fields = c.fields()
    let body = fields.remove("body")
    let _ = fields.remove("breakable", default: none)
    table.cell(..fields, breakable: true, body)
  } else { table.cell(breakable: true, c) }

  let body = if rows.len() == 0 and empty != none {
    (table.cell(colspan: n, align: center, text(fill: gray(500), empty)),)
  } else {
    let room = size.height - measure(alone(table.header(..header)), width: size.width).height
    rows.map(row => {
      let cells = if type(row) == array { row } else { (row,) }
      let too-tall = long(cells) and measure(alone(..cells), width: size.width).height > room
      if too-tall { cells.map(breakable) } else { cells }
    }).flatten()
  }

  block(
    width: 100%,
    stroke: outer.at("stroke", default: px(1) + gray(300)),
    radius: outer.at("radius", default: px(6)),
    clip: true,
    styled({
    set table.cell(breakable: false)
    fit-cells(columns, table(
      columns: sizes,
      inset: inset,
      align: (x, y) => if y == 0 { header-align.at(x) + horizon } else {
        align.at(x) + horizon
      },
      fill: (_, y) => if y == 0 { soft-background },
      stroke: (x, y) => (
        left: if x > 0 { line },
        top: if y > 0 { line },
      ),
      table.header(..header),
      ..body,
    ))
    }),
  )
})

/// Small print at the end of a document ("Created by", "Location", ...).
#let print-meta(left: none, right: none) = block(above: px(8), {
  set text(size: px(10), fill: gray(500))
  grid(
    columns: (1fr, auto),
    column-gutter: px(12),
    left, right,
  )
})

/// Small uppercase title above a document, e.g. "DISPENSE ORDER".
#let doc-heading(title) = block(
  below: px(8),
  text(
    size: text-size.sm,
    weight: "semibold",
    fill: gray(500),
    tracking: 0.05em,
    upper(title),
  ),
)

/// "Label : value" rows. Each row is `(label, value)`; a missing value is "-".
#let detail-rows(rows, label-width: px(128)) = stack(
  spacing: px(8),
  ..rows.map(row => grid(
    columns: (label-width, auto, 1fr),
    text(fill: gray(600), row.label),
    text(fill: gray(600), ":"),
    pad(left: px(4), fit-words(text(weight: "semibold", if (
      row.value == none or row.value == ""
    ) { "-" } else { row.value }))),
  )),
)

/// Two columns of detail rows under a rule, as at the top of pharmacy documents.
#let patient-details(left, right) = block(
  width: 100%,
  above: 0pt,
  below: px(16),
  inset: (top: px(8)),
  stroke: (top: px(1) + gray(200)),
  grid(
    columns: (1fr, 1fr),
    column-gutter: px(24),
    detail-rows(left), detail-rows(right),
  ),
)

#let _facility-info(facility, narrow) = {
  let name-size = if narrow { text-size.xl } else { text-size.xxl }
  text(size: name-size, weight: "semibold", facility.name)
  set text(size: text-size.xs, fill: gray(500))
  if facility.address != none { linebreak(); facility.address }
  if facility.phone != none { linebreak(); facility.phone }
}

#let _logo(logo) = {
  let width = if logo.width != none { px(logo.width) } else { auto }
  let height = if logo.height != none { px(logo.height) } else { auto }
  if width == auto and height == auto { height = px(40) }
  image(logo.path, width: width, height: height, fit: "contain")
}

#let _header(header) = {
  if header == none or header.hidden { return }

  if header.image != none {
    return block(below: px(16), bounded-image(
      header.image.path,
      max-width: px(768),
      max-height: if header.image.max_height != none {
        px(header.image.max_height)
      },
    ))
  }

  let logo = if header.logo != none { _logo(header.logo) }
  let alignment = if header.logo == none { "right" } else {
    header.logo.alignment
  }

  block(
    width: 100%,
    inset: (bottom: px(8)),
    stroke: (bottom: px(1) + border-color),
    below: px(12),
    // Measured across the page: next to a wide logo, the name's own cell is
    // narrow even on A4.
    layout(size => {
      let info = box(_facility-info(header.facility, _is-narrow(size.width)))
      if alignment == "center" {
        stack(spacing: px(8), align(center, logo), info)
      } else if alignment == "left" {
        grid(
          columns: (auto, 1fr),
          column-gutter: px(12),
          logo, align(right, info),
        )
      } else {
        grid(
          columns: (1fr, auto),
          column-gutter: px(12),
          info, logo,
        )
      }
    }),
  )
}

#let _tiled-watermark(watermark) = {
  let size = (px(220), px(100))
  let fill = gray(900).transparentize((1 - watermark.opacity) * 100%)
  let tile = tiling(size: size, block(
    width: size.at(0),
    height: size.at(1),
    align(center + horizon, rotate(watermark.rotation * 1deg, reflow: false, text(
      font: fonts,
      size: px(12),
      weight: "semibold",
      tracking: px(2),
      fill: fill,
      watermark.text,
    ))),
  ))
  place(top + left, rect(width: 100%, height: 100%, fill: tile, stroke: none))
}

#let _status-watermark(status) = {
  let colour = (
    red: palette("red", 600),
    gray: gray(600),
    yellow: palette("yellow", 600),
  ).at(status.color, default: palette("red", 600))
  place(center + horizon, rotate(-30deg, reflow: false, text(
    font: fonts,
    size: px(60),
    weight: "bold",
    tracking: 0.1em,
    fill: colour.transparentize(80%),
    upper(status.text),
  )))
}

/// "Patient: name" on the left and the identifiers on the right, for the top of
/// continuation pages. Takes `{ name, identifiers: [{ label, value }] }`.
#let patient-running-header(patient, label) = {
  set text(size: 8pt, fill: gray(700))
  grid(
    columns: (1fr, auto),
    column-gutter: px(16),
    align: (left + bottom, right + bottom),
    [#label: #patient.name],
    patient.identifiers.map(id => id.label + ": " + id.value).join(" | "),
  )
}

// Shown on every page except the first, which has the full header.
#let _running-header(running-header) = if running-header != none {
  context if counter(page).get().first() > 1 { running-header }
}

#let _page-number(template) = context {
  let total = counter(page).final().first()
  let current = counter(page).get().first()
  set text(size: px(10), fill: gray(500))
  align(center, template
    .replace("{current}", str(current))
    .replace("{total}", str(total)))
}

/// Applies the facility's print template: page, header, footer image,
/// watermarks and page numbers. Use as `#show: document.with(data.layout)`.
/// `running-header` repeats on pages after the first if the top margin is 8mm+.
#let document(layout, body, running-header: none) = {
  let page-config = layout.page
  let margin = page-config.margin

  set std.document(title: layout.title)
  set page(
    paper: page-config.paper,
    flipped: page-config.flipped,
    margin: (
      top: margin.top * 1mm,
      right: margin.right * 1mm,
      bottom: margin.bottom * 1mm,
      left: margin.left * 1mm,
    ),
    // Above the content so opaque header images don't hide watermarks.
    foreground: {
      if layout.watermark != none { _tiled-watermark(layout.watermark) }
      if layout.status_watermark != none {
        _status-watermark(layout.status_watermark)
      }
    },
    header: _running-header(running-header),
    header-ascent: px(4),
    footer: _page-number(layout.labels.page_x_of_y),
  )
  // Measure lines like CSS (ascender to descender) so Tailwind spacing carries
  // over: `stack(spacing: px(4))` is `gap-1`. Leading gives `text-sm`'s ~1.43.
  set text(
    font: fonts,
    size: text-size.sm,
    fill: foreground,
    top-edge: "ascender",
    bottom-edge: "descender",
  )
  set par(leading: 0.25em, spacing: px(8))
  show strong: set text(weight: "semibold")

  _header(layout.header)
  body

  if layout.footer_image != none {
    // Like `mt-auto`: push the footer image to the bottom of the last page.
    v(1fr)
    block(above: px(8), bounded-image(
      layout.footer_image.path,
      max-height: if layout.footer_image.max_height != none {
        px(layout.footer_image.max_height)
      },
    ))
  }
}
