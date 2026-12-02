import { useRef, type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Scissors,
  Table as TableIcon,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Dropdown } from "../../../components/ui/Dropdown";
import { T } from "../../../app/copy";

// FLOW-401: the document editor's toolbar. It acts on the part last focused (the
// document, its header or its footer); table and list tools only apply to the
// document.

const sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const ACCEPTED_IMAGES = "image/png,image/jpeg,image/gif";

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant={active ? "outline" : "ghost"} size="icon" aria-label={label}
      aria-pressed={active === undefined ? undefined : active} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

const readImage = (file: File) =>
  new Promise<{ src: string; width: number; height: number }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The picture could not be read."));
    reader.onload = () => {
      const src = String(reader.result);
      const image = new Image();
      image.onload = () => resolve({ src, width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error("The picture could not be read."));
      image.src = src;
    };
    reader.readAsDataURL(file);
  });

export function EditorToolbar({ editor, isBody, disabled, onError }: { editor: Editor | null; isBody: boolean; disabled: boolean; onError: (message: string) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => current ? {
      block: current.isActive("heading") ? `h${current.getAttributes("heading").level}` : "p",
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      size: String(current.getAttributes("textStyle").fontSize ?? "").replace("pt", ""),
      color: String(current.getAttributes("textStyle").color ?? "#000000"),
      align: (["center", "right", "justify"] as const).find((value) => current.isActive({ textAlign: value })) ?? "left",
      bullet: current.isActive("bulletList"),
      ordered: current.isActive("orderedList"),
      inTable: current.isActive("table"),
      borders: current.getAttributes("table").borders !== false,
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    } : null,
  });
  if (!editor || !state) return null;
  const off = disabled || !editor.isEditable;
  const chain = () => editor.chain().focus();
  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Formatting">
      <Tool label="Undo" disabled={off || !state.canUndo} onClick={() => chain().undo().run()}><Undo2 size={16} /></Tool>
      <Tool label="Redo" disabled={off || !state.canRedo} onClick={() => chain().redo().run()}><Redo2 size={16} /></Tool>
      {isBody && (
        <Dropdown aria-label="Text style" value={state.block} disabled={off} onChange={(event) => {
          const value = event.target.value;
          if (value === "p") chain().setParagraph().run();
          else chain().setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6 }).run();
        }}>
          <option value="p">Normal text</option>
          {[1, 2, 3, 4].map((level) => <option key={level} value={`h${level}`}>{`Heading ${level}`}</option>)}
        </Dropdown>
      )}
      <Dropdown aria-label="Font size" value={state.size} disabled={off} onChange={(event) =>
        event.target.value ? chain().setFontSize(`${event.target.value}pt`).run() : chain().unsetFontSize().run()}>
        <option value="">Size</option>
        {sizes.map((size) => <option key={size} value={String(size)}>{size}</option>)}
      </Dropdown>
      <Tool label="Bold" active={state.bold} disabled={off} onClick={() => chain().toggleBold().run()}><Bold size={16} /></Tool>
      <Tool label="Italic" active={state.italic} disabled={off} onClick={() => chain().toggleItalic().run()}><Italic size={16} /></Tool>
      <Tool label="Underline" active={state.underline} disabled={off} onClick={() => chain().toggleUnderline().run()}><Underline size={16} /></Tool>
      <label className="doc-toolbar-color">
        <span className="sr-only"><T id="proposal-editor.toolbar.text-color">Text color</T></span>
        <input type="color" aria-label="Text color" value={/^#[0-9a-f]{6}$/i.test(state.color) ? state.color : "#000000"} disabled={off}
          onChange={(event) => chain().setColor(event.target.value).run()} />
      </label>
      <Tool label="Align left" active={state.align === "left"} disabled={off} onClick={() => chain().setTextAlign("left").run()}><AlignLeft size={16} /></Tool>
      <Tool label="Center" active={state.align === "center"} disabled={off} onClick={() => chain().setTextAlign("center").run()}><AlignCenter size={16} /></Tool>
      <Tool label="Align right" active={state.align === "right"} disabled={off} onClick={() => chain().setTextAlign("right").run()}><AlignRight size={16} /></Tool>
      <Tool label="Justify" active={state.align === "justify"} disabled={off} onClick={() => chain().setTextAlign("justify").run()}><AlignJustify size={16} /></Tool>
      {isBody && <>
        <Tool label="Bulleted list" active={state.bullet} disabled={off} onClick={() => chain().toggleBulletList().run()}><List size={16} /></Tool>
        <Tool label="Numbered list" active={state.ordered} disabled={off} onClick={() => chain().toggleOrderedList().run()}><ListOrdered size={16} /></Tool>
        <Tool label="Insert table" disabled={off || state.inTable} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run()}><TableIcon size={16} /></Tool>
        <Tool label="Page break" disabled={off} onClick={() => chain().setPageBreak().run()}><Scissors size={16} /></Tool>
      </>}
      <Tool label="Insert picture" disabled={off} onClick={() => picker.current?.click()}><ImagePlus size={16} /></Tool>
      <input ref={picker} type="file" accept={ACCEPTED_IMAGES} hidden aria-label="Picture file" onChange={async (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
          const image = await readImage(file);
          chain().insertContent({ type: "image", attrs: { ...image, alt: file.name } }).run();
        } catch (cause) {
          onError((cause as Error).message);
        }
      }} />
      {isBody && state.inTable && (
        <span className="doc-toolbar-table" role="group" aria-label="Table">
          <Button type="button" variant="ghost" disabled={off} onClick={() => chain().addRowAfter().run()}><T id="proposal-editor.toolbar.add-row">+ Row</T></Button>
          <Button type="button" variant="ghost" disabled={off} onClick={() => chain().addColumnAfter().run()}><T id="proposal-editor.toolbar.add-column">+ Column</T></Button>
          <Button type="button" variant="destructive-ghost" disabled={off} onClick={() => chain().deleteRow().run()}><T id="proposal-editor.toolbar.delete-row">− Row</T></Button>
          <Button type="button" variant="destructive-ghost" disabled={off} onClick={() => chain().deleteColumn().run()}><T id="proposal-editor.toolbar.delete-column">− Column</T></Button>
          <Button type="button" variant="ghost" disabled={off || !editor.can().mergeCells()} onClick={() => chain().mergeCells().run()}><T id="proposal-editor.toolbar.merge">Merge cells</T></Button>
          <Button type="button" variant="ghost" disabled={off || !editor.can().splitCell()} onClick={() => chain().splitCell().run()}><T id="proposal-editor.toolbar.split">Split cell</T></Button>
          <Button type="button" variant="ghost" disabled={off} aria-pressed={state.borders}
            onClick={() => chain().updateAttributes("table", { borders: !state.borders }).run()}><T id="proposal-editor.toolbar.borders">Borders</T></Button>
          <Button type="button" variant="destructive-ghost" disabled={off} onClick={() => chain().deleteTable().run()}><T id="proposal-editor.toolbar.delete-table">Delete table</T></Button>
        </span>
      )}
    </div>
  );
}
