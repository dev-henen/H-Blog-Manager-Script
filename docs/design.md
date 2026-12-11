# Designing pages

The **Design** section of the dashboard is a visual page builder. You place frames, text, pictures and buttons on a
canvas, arrange them, and see the result at desktop, tablet and phone sizes. A designed page is saved with the page
and shown by your theme like any other page.

Writing is still there for text: posts are written in *Writing*, and *Pages* manages your pages (their order, address,
menu entry and status). From *Pages*, **Design** opens a page in the designer.

## The Design section

*Design* has three tabs:

- **Pages:** your pages, each with a live preview. Click one to design it. **New page** asks for a layout to start from.
- **Sections:** parts of a page you can reuse (a hero, a price table, a footer). The built-in ones can be customised and
  saved as your own.
- **Layouts:** whole pages to start new pages from. Built-in: Blank, Landing page, About us, Pricing page, Coming soon.

- **Form entries:** what visitors sent with the forms on your pages (see Forms below).

Right-click any card for more actions, such as opening it in a window or deleting it.

## The designer

| Area | What it holds |
|---|---|
| Toolbar | Insert buttons (frame, text, heading, image, button, icon, form), the draw tool, undo and redo, screen size, rulers, zoom |
| Left | **Layers**, the page as a tree, and **Insert**, elements and sections to click or drag onto the canvas |
| Centre | The canvas: the page at the chosen screen width |
| Right | Settings for the selected layer, or for the page when nothing is selected |

The side panels can be resized by dragging their edges.

### Frames and layouts

Everything sits inside **frames**. A frame arranges what is inside it in one of four ways:

- **Column:** one under another, with a gap. This is how most pages are built.
- **Row:** side by side. Choose *Stack as a column on* phones (or tablets and phones) so rows don't get squeezed.
- **Grid:** a number of equal columns, for cards and galleries.
- **Free:** place things anywhere by dragging them. While you drag, they snap to the frame's edges and centre and to
  the other layers, and guide lines show where. Hold Alt to drag without snapping, Shift to move in a straight line.

The page itself is the outermost frame. Select it (or click *Page width and background* in the page settings) to set
the content width, background and spacing of the whole page.

### Working on the canvas

- **Select** a layer by clicking it; Shift+click adds to the selection. Esc selects the frame around it. Drag from an
  empty part of the page to draw a selection box: everything fully inside it is selected (a frame that fits whole is
  selected rather than its contents); hold Shift to add to the selection.
- **Move** a layer by dragging it: in a column, row or grid a line shows where it will land; drop it on another frame to
  move it inside. In a free frame it moves to where you drop it. When several layers of the same frame are selected,
  dragging one moves them all.
- **Draw a frame** with the draw tool (R): drag out a rectangle where the frame should go. In a free frame it gets that
  position and size; in a column or row it is placed where you drew it, at that size (or full width when drawn across).
- **Align** layers placed freely: the buttons in the settings line one layer up with its frame, or several with each
  other (left, centre, right, top, middle, bottom), and space three or more evenly across or down.
- **Resize** with the handles around the selection. Shift keeps the proportions. The size settings then show the new
  width or height; *Fill* and *Fit content* bring back automatic sizes.
- **Edit text** by double-clicking it (or pressing Enter). Esc or a click elsewhere finishes. While editing, select
  words and use the bar above the text, or Ctrl+B, Ctrl+I and Ctrl+K, for bold, italic and links. Pasted text arrives
  without its formatting. Shift+Enter or Enter starts a new line.
- **Pictures:** double-click an image to choose one from your media.
- **Forms:** add a form to collect messages, sign-ups or requests. A new form asks for a name, email and message; in
  its settings add, remove and reorder fields (short or long text, email, phone, a choice, a tick box), mark them
  required, and set the button's label and the message people see after sending. Tick *Email the site's admins* to get
  an email for each entry. Everything sent is listed under *Design, Form entries*, newest first: open an entry to read
  it (it is then marked read), reply by email, delete it, or download all entries as a CSV file. Spam is kept out with a
  hidden field and a limit of ten entries an hour from one address. The built-in *Contact form* section is a ready
  start.
- **Fonts:** besides the theme's font and the system fonts, texts and buttons can use eight fonts that come with
  Penrook: Inter, DM Sans, Space Grotesk, Outfit, Playfair Display, Lora, Fraunces and JetBrains Mono. They are served
  from your own site (no outside font service), and only the ones a page uses are loaded.
- **Icons:** choose one of about 60 line icons (with a search) in the settings, with its size and colour. Give it a
  label for screen readers when it means something on its own, such as an icon that is a link.
- **Rulers** along the top and left show the page in pixels and mark the selected layers; Shift+R or the ruler button
  hides and shows them.
- **Zoom** with Ctrl and the mouse wheel or the zoom buttons; click the percentage to fit the page to the window. Drag
  with the middle mouse button, or hold Space and drag, to move around.
- **Right-click** a layer for copy and paste, copy and paste style, wrap in a frame, move up or down, hide, save as
  section and delete.

In **Layers** you can drag layers to reorder them, fold frames, lock a layer (so it can't be selected or moved on the
canvas) and hide it.

### Tablet and phone

The screen size buttons show the page at 1280, 820 or 390 pixels wide. The page is designed at desktop size first.
A change made while looking at tablet applies to tablets and phones; a change made at phone size applies to phones
only. Changed settings are marked, with a button to go back to the larger screen's value, and *Reset* at the top of
the settings undoes all of that layer's changes for the size. A layer can also be hidden on one screen size only.

### Page settings

Click an empty part of the canvas, or press Esc until nothing is selected, to see the page settings: title, address,
status (published or draft), whether it appears in the site menu, the description for search engines, and the layout:

- **Inside the theme:** the theme's header, menu and footer go around your design.
- **Full canvas:** your design is the whole page. Add your own header and footer (there is a Footer section for this).

### Saving and previewing

**Save** (or Ctrl+S) stores the page; the tab shows a dot while there are unsaved changes, and you are asked before
closing a tab with unsaved work. Unsaved work is also kept in this browser as you go: if the tab or browser closes
before you save, opening the design again offers to restore it. **Preview** opens the page as visitors will see it, with your theme's colours and
fonts. For pages inside the theme, the canvas already shows the theme's fonts, text colour and background (and its dark
mode); full-canvas pages are shown on a plain white page, as visitors get them. Colour settings offer the theme's colours
as swatches; a swatch copies the colour, so changing theme later does not change it.

Pages first written as text open as layers in the designer, keeping bold, italic and links. Nothing changes until you
save.

### Reusing work

- **Save as section:** select one or more layers, right-click and choose *Save as section*. It then appears under
  Insert in every design and in *Design, Sections*.
- **Linked sections:** a saved section inserted from Insert is linked: change the section once (in *Design, Sections*,
  or *Edit section* in its settings) and every page that uses it follows when you save. Its layers can't be changed
  from the page; to change it on one page only, right-click it and choose *Unlink, keep a copy*. Deleting a saved
  section leaves a copy on the pages that used it. The built-in sections are always copied.
- **Layouts:** design a page layout under *Design, Layouts, New layout*; new pages can then start from it.
- **Copy and paste** works between pages, and between dashboard tabs and windows.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| F, T, H, I, B | Insert a frame, text, heading, image or button |
| R | Draw a frame (Esc cancels) |
| Shift+R | Show or hide the rulers |
| Alt+A, Alt+H, Alt+D | Align left, centre, right (free frames) |
| Alt+W, Alt+V, Alt+S | Align top, middle, bottom (free frames) |
| Enter | Edit text, or select the first layer inside a frame |
| Esc | Select the frame around the selection |
| Delete | Delete the selection |
| Arrows | Nudge by 1 px in a free frame (Shift: 10 px), otherwise move up or down in the order |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut, paste |
| Ctrl+D | Duplicate |
| Ctrl+G, Ctrl+Shift+G | Wrap in a frame, remove a frame but keep its contents |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Ctrl+S | Save |
| Ctrl+=, Ctrl+-, Ctrl+0 | Zoom in, zoom out, fit |

On a Mac use Cmd instead of Ctrl.

## For theme and engine developers

Designs are stored as JSON with the page (`pages.design`) and rendered to HTML and CSS by the server. Themes receive the
result in `page.content`, with `page.design` set to true: `page.twig` should then print only `{{ page.content|raw }}`,
without the page title or a text-styling wrapper (see the [theme kit](penrook-theme-kit.md)). A full-canvas page is
rendered without the theme's layout. The format, the validation rules and the exact HTML every engine must produce are
in [shared/contract/DESIGN.md](../shared/contract/DESIGN.md).
