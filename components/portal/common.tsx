import { useState, useRef, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import type { View, Attachment } from "@/lib/portal/model";
import { Paperclip, Download } from "lucide-react";
export type Props = {
  v: View;
  run: (input: Record<string, unknown>, form?: FormData) => Promise<boolean>;
  target: string;
};
export const stamp = (at: string) =>
  new Date(at).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
export const day = (date: string) =>
  date ? date.split("-").reverse().join("/") : "Sem prazo";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="portal max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle className="pr-6">{title}</DialogTitle>
        <DialogDescription className="sr-only">
          LaIAMAP · {title}
        </DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Required() {
  return (
    <span className="ml-1 text-red-500" aria-label="obrigatório">
      *
    </span>
  );
}
export function Field({
  label,
  name,
  type = "text",
  value = "",
  required = false,
}: {
  label: ReactNode;
  name: string;
  type?: string;
  value?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      {required && <Required />}
      {type === "area" ? (
        <textarea
          name={name}
          required={required}
          defaultValue={value}
          rows={3}
          maxLength={5000}
        />
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          maxLength={160}
        />
      )}
    </label>
  );
}
export type Choices = (string | { id: string; name: string })[];
export function Pick({
  label,
  name,
  options,
  value,
  empty,
  onChange,
  required = false,
}: {
  label: string;
  name: string;
  options: Choices;
  value?: string;
  empty?: string;
  onChange?: (s: string) => void;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      {required && <Required />}
      <select
        required={required}
        defaultValue={value}
        name={name}
        onChange={(e) => onChange?.(e.target.value)}
      >
        {empty && <option value="">{empty}</option>}
        {options.map((item) =>
          typeof item === "string" ? (
            <option key={item}>{item}</option>
          ) : (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ),
        )}
      </select>
    </label>
  );
}
export function Multi({
  label,
  name,
  options,
  values = [],
  selectAll = false,
  required = false,
}: {
  label: string;
  name: string;
  options: Choices;
  values?: string[];
  selectAll?: boolean;
  required?: boolean;
}) {
  const [selection, setSelection] = useState(values);
  const ids = options.map((o) => (typeof o === "string" ? o : o.id));
  const count = ids.filter((id) => selection.includes(id)).length;
  return (
    <fieldset data-required={required || undefined}>
      <legend>
        {label}
        {required && <Required />}
      </legend>
      {selectAll && ids.length > 0 && (
        <label className="flex items-center gap-2 p-2">
          <input
            type="checkbox"
            ref={(el) => {
              if (el) el.indeterminate = count > 0 && count < ids.length;
            }}
            checked={count === ids.length}
            onChange={(e) => setSelection(e.target.checked ? ids : [])}
          />
          Todos ({count}/{ids.length})
        </label>
      )}
      <div className="max-h-44 overflow-y-auto rounded-lg border p-2">
        {options.length === 0 && <small>Nenhuma opção disponível.</small>}
        {options.map((o) => {
          const { id, name: title } =
            typeof o === "string" ? { id: o, name: o } : o;
          return (
            <label key={id} className="flex items-center gap-2 p-1">
              <input
                type="checkbox"
                name={name}
                value={id}
                {...(selectAll
                  ? {
                      checked: selection.includes(id),
                      onChange: () =>
                        setSelection((old) =>
                          old.includes(id)
                            ? old.filter((k) => k !== id)
                            : [...old, id],
                        ),
                    }
                  : { defaultChecked: values.includes(id) })}
              />
              {title}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
export function Upload() {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  function update(next: File[]) {
    const transfer = new DataTransfer();
    next.forEach((f) => transfer.items.add(f));
    if (input.current) input.current.files = transfer.files;
    setFiles(next);
  }
  function add(incoming: File[]) {
    const unique = [...files];
    for (const f of incoming)
      if (
        !unique.some(
          (v) =>
            v.name === f.name &&
            v.size === f.size &&
            v.lastModified === f.lastModified,
        )
      )
        unique.push(f);
    if (
      unique.some(
        (f) =>
          ![
            "application/pdf",
            "image/jpeg",
            "image/png",
            "image/webp",
          ].includes(f.type),
      )
    ) {
      setError("Selecione PDF, JPEG, PNG ou WebP.");
      update(files);
      return;
    }
    if (unique.length > 5 || unique.reduce((n, f) => n + f.size, 0) > 3000000) {
      setError("Limite de 5 arquivos e 3 MB no total.");
      update(files);
      return;
    }
    setError("");
    update(unique);
  }
  return (
    <fieldset>
      <legend>PDF ou imagens · até 5 arquivos e 3 MB no total</legend>
      <div
        className={
          "rounded-xl border-2 border-dashed p-4 text-center " +
          (drag ? "border-primary bg-primary/15" : "border-border")
        }
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            setDrag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add([...e.dataTransfer.files]);
        }}
      >
        <p>Arraste e solte os arquivos aqui</p>
        <button
          type="button"
          className="btn mt-2"
          onClick={() => input.current?.click()}
        >
          Selecionar arquivos
        </button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf,image/jpeg,image/png,image/webp"
          name="files"
          multiple
          className="sr-only"
          aria-label="Selecionar arquivos"
          onChange={(e) => add([...(e.currentTarget.files || [])])}
        />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-rose-300">
          {error}
        </p>
      )}
      <ul className="mt-2 space-y-2">
        {files.map((f, i) => (
          <li
            className="bar rounded-lg border p-2"
            key={f.name + f.size + f.lastModified}
          >
            <span className="min-w-0 break-all">
              {f.name}{" "}
              <small>
                (
                {(f.size / 1024).toLocaleString("pt-BR", {
                  maximumFractionDigits: 0,
                })}{" "}
                KB)
              </small>
            </span>
            <button
              type="button"
              className="btn shrink-0"
              aria-label={"Remover " + f.name}
              onClick={() => {
                update(files.filter((_, j) => j !== i));
                setError("");
              }}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
export function Docs({ files }: { files: Attachment[] }) {
  const [open, setOpen] = useState("");
  return (
    <>
      {files.map((f) => (
        <div key={f.id}>
          <div className="flex justify-between gap-3">
            <button
              type="button"
              className="flex min-w-0 items-center gap-2 text-violet-200"
              onClick={() => setOpen(open === f.id ? "" : f.id)}
            >
              <Paperclip size={15} />
              {f.name}
            </button>
            <a
              href={"/api/portal?open=" + f.id + "&download"}
              className="flex items-center gap-1"
            >
              <Download size={14} />
              Baixar
            </a>
          </div>
          {open === f.id && (
            <iframe
              className="h-[55vh] w-full"
              title={f.name}
              src={"/api/portal?open=" + f.id}
            />
          )}
        </div>
      ))}
    </>
  );
}
export function Form({
  submit,
  children,
  button = "Salvar",
}: {
  submit: (data: FormData) => void;
  children: ReactNode;
  button?: string;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const empty = [
          ...e.currentTarget.querySelectorAll("fieldset[data-required]"),
        ].find((group) => !group.querySelector("input:checked"));
        if (empty) {
          empty.querySelector("input")?.focus();
          alert(
            "Selecione ao menos uma opção em " +
              empty.querySelector("legend")?.textContent,
          );
          return;
        }
        submit(new FormData(e.currentTarget));
      }}
    >
      <p className="text-xs text-muted-foreground">
        <Required /> Campo obrigatório
      </p>
      {children}
      <button className="primary">{button}</button>
    </form>
  );
}
export const rows = "grid gap-3 sm:grid-cols-2";
export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export function Pages<T>({
  items,
  render,
}: {
  items: T[];
  render: (item: T) => ReactNode;
}) {
  const [page, go] = useState(0);
  const size = 24;
  const last = Math.max(0, Math.ceil(items.length / size) - 1);
  const index = Math.min(page, last);
  return (
    <>
      {items.slice(index * size, index * size + size).map(render)}
      {last > 0 && (
        <div className="bar col-span-full">
          <button
            className="btn"
            disabled={!index}
            onClick={() => go(index - 1)}
          >
            Anterior
          </button>
          <small>
            Página {index + 1} de {last + 1}
          </small>
          <button
            className="btn"
            disabled={index === last}
            onClick={() => go(index + 1)}
          >
            Próxima
          </button>
        </div>
      )}
    </>
  );
}
