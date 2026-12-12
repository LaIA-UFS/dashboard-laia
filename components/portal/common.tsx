import { useState, type ReactNode } from "react";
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
export function Field({
  label,
  name,
  type = "text",
  value = "",
  required = false,
}: {
  label: string;
  name: string;
  type?: string;
  value?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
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
}: {
  label: string;
  name: string;
  options: Choices;
  value?: string;
  empty?: string;
  onChange?: (s: string) => void;
}) {
  return (
    <label>
      {label}
      <select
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
}: {
  label: string;
  name: string;
  options: Choices;
  values?: string[];
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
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
                defaultChecked={values.includes(id)}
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
  return (
    <label>
      Documentos em PDF · até 5 arquivos e 3 MB no total
      <input type="file" accept="application/pdf" name="files" multiple />
    </label>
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
              href={"/api/portal?file=" + f.id + "&download"}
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
              src={"/api/portal?file=" + f.id}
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
        submit(new FormData(e.currentTarget));
      }}
    >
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
