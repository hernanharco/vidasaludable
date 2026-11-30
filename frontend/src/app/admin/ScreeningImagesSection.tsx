import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  api,
  type CustomerImage,
  type ImageKind,
} from "./api";
import { toErrorState } from "./ErrorBanner";
import { ImageWithFallback } from "../components/figma/ImageWithFallback";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  formatDateTime,
  INPUT,
  KIND_BADGE,
  KIND_LABEL,
  PRIMARY_BUTTON,
  readAsDataUrl,
} from "./screeningConstants";

export function ScreeningImagesSection({
  images,
  customerId,
  onChanged,
}: {
  images: CustomerImage[];
  customerId: number;
  onChanged: () => void;
}) {
  // Upload form
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadKind, setUploadKind] = useState<ImageKind>("tamizaje");
  const [uploadTakenAt, setUploadTakenAt] = useState("");
  const [uploadNotes, setUploadNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Lightbox
  const [lightbox, setLightbox] = useState<CustomerImage | null>(null);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    setUploading(true);
    try {
      const payload = await readAsDataUrl(uploadFile);
      await api.uploadCustomerImage(customerId, {
        data: payload,
        kind: uploadKind,
        ...(uploadTakenAt ? { taken_at: uploadTakenAt } : {}),
        ...(uploadNotes.trim() ? { notes: uploadNotes.trim() } : {}),
      });
      toast.success("Imagen subida");
      setUploadFile(null);
      setUploadTakenAt("");
      setUploadNotes("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      onChanged();
    } catch (e) {
      toast.error(`No se pudo subir la imagen: ${toErrorState(e).detail}`);
    } finally {
      setUploading(false);
    }
  };

  return (
    <section>
      <h2 className="font-serif text-lg">Tamizaje e imágenes</h2>
      {images.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500">
          Sin imágenes registradas.
        </p>
      ) : (
        <ul className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {images.map((img) => {
            const label = KIND_LABEL[img.kind] ?? img.kind;
            return (
              <li
                key={img.id}
                className="border border-stone-200 bg-white overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setLightbox(img)}
                  className="block w-full"
                >
                  <ImageWithFallback
                    src={img.cloudinarySecureUrl}
                    alt={`Imagen de ${label}`}
                    className="w-full h-32 object-cover bg-stone-100"
                  />
                </button>
                <div className="p-2">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${KIND_BADGE[img.kind] ?? KIND_BADGE.otro}`}
                  >
                    {label}
                  </span>
                  <p className="mt-1 text-xs text-stone-500">
                    {formatDateTime(img.takenAt ?? img.createdAt)}
                  </p>
                  {img.notes && (
                    <p className="mt-1 text-xs text-stone-600 break-words">
                      {img.notes}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form
        onSubmit={handleUpload}
        noValidate
        className="mt-3 p-4 border border-stone-200 bg-stone-50 space-y-3"
      >
        <div className="flex flex-wrap items-end gap-3">
          <label
            htmlFor="screening-image-file"
            className="block text-xs font-medium text-stone-600"
          >
            Imagen (JPG/PNG, máx. 8 MB)
          </label>
          <input
            ref={fileInputRef}
            id="screening-image-file"
            type="file"
            accept="image/*"
            onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
            className="block w-56 text-sm text-stone-700"
          />
          <label
            htmlFor="screening-image-kind"
            className="block text-xs font-medium text-stone-600"
          >
            Tipo
          </label>
          <select
            id="screening-image-kind"
            value={uploadKind}
            onChange={(e) => setUploadKind(e.target.value as ImageKind)}
            className="w-36 border border-stone-300 px-3 py-2 text-sm bg-white"
          >
            <option value="tamizaje">Tamizaje</option>
            <option value="evolucion">Evolución</option>
            <option value="otro">Otro</option>
          </select>
          <label
            htmlFor="screening-image-taken"
            className="block text-xs font-medium text-stone-600"
          >
            Fecha del reporte (opcional)
          </label>
          <input
            id="screening-image-taken"
            type="date"
            value={uploadTakenAt}
            onChange={(e) => setUploadTakenAt(e.target.value)}
            className={`${INPUT} w-40`}
          />
          <label
            htmlFor="screening-image-notes"
            className="block grow text-xs font-medium text-stone-600"
          >
            Notas (opcional)
          </label>
          <input
            id="screening-image-notes"
            type="text"
            value={uploadNotes}
            onChange={(e) => setUploadNotes(e.target.value)}
            placeholder="Ej. Escaneo RENPHO del 10/01"
            className={INPUT}
          />
        </div>
        <button
          type="submit"
          disabled={!uploadFile || uploading}
          className={PRIMARY_BUTTON}
        >
          {uploading ? "Subiendo…" : "Subir imagen"}
        </button>
      </form>

      {lightbox && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setLightbox(null);
          }}
        >
          <DialogContent className="sm:max-w-3xl bg-white">
            <DialogHeader>
              <DialogTitle>{`Imagen de ${KIND_LABEL[lightbox.kind] ?? lightbox.kind}`}</DialogTitle>
            </DialogHeader>
            <ImageWithFallback
              src={lightbox.cloudinarySecureUrl}
              alt={`Imagen de ${KIND_LABEL[lightbox.kind] ?? lightbox.kind}`}
              className="w-full max-h-[65vh] object-contain bg-stone-100"
            />
            <p className="text-xs text-stone-500">
              {formatDateTime(lightbox.takenAt ?? lightbox.createdAt)}
            </p>
            {lightbox.notes && (
              <p className="text-sm text-stone-600">{lightbox.notes}</p>
            )}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
