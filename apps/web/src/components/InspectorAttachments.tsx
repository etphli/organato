import { ExternalLink, Link2 } from "lucide-react";
import { useRef, useState } from "react";
import type { OrganatoItem } from "@organato/domain/core";
import {
  attachmentHref,
  IntegrationRequestError,
  uploadAttachment,
} from "../lib/integrationApi";
import { useOrganatoActions } from "../state/OrganatoProvider";
import { OrganatoSelect } from "./OrganatoControls";

export function InspectorAttachments({ item }: { item: OrganatoItem }) {
  const { dispatch } = useOrganatoActions();
  const [addingLink, setAddingLink] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkType, setLinkType] = useState<
    "reference" | "brief" | "rubric" | "working_document" | "other"
  >("other");
  const [linkError, setLinkError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const uploadFile = async (file: File) => {
    if (uploading) return;
    if (file.size > 10_000_000) {
      dispatch({
        type: "toast",
        message: "That file is over the 10 MB limit.",
      });
      return;
    }
    setUploading(true);
    try {
      const { item: updated } = await uploadAttachment(
        item.id,
        file,
        file.name,
        linkType,
      );
      dispatch({ type: "replaceItem", item: updated });
      dispatch({ type: "toast", message: "File attached" });
    } catch (error) {
      dispatch({
        type: "toast",
        message:
          error instanceof IntegrationRequestError
            ? error.message
            : "The file could not be attached.",
      });
    } finally {
      setUploading(false);
    }
  };
  return (
    <section className="inspector-section">
      <h2>
        Attachments{" "}
        {item.attachments.length ? (
          <small>{item.attachments.length}</small>
        ) : null}
      </h2>
      {item.attachments.length
        ? item.attachments.map((attachment) => (
            <a
              className="attachment-row"
              key={attachment.id}
              href={attachmentHref(attachment)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Link2 size={14} /> {attachment.label} <ExternalLink size={12} />
            </a>
          ))
        : null}
      {addingLink ? (
        <form
          className="attachment-form"
          onSubmit={(event) => {
            event.preventDefault();
            // Normalize instead of silently rejecting: trim stray
            // whitespace and assume https when no scheme is pasted.
            let url = linkUrl.trim();
            if (url && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
              url = `https://${url}`;
            }
            try {
              const target = new URL(url);
              if (
                !linkLabel.trim() ||
                target.protocol !== "https:" ||
                !target.hostname
              ) {
                throw new Error("Invalid attachment link");
              }
              url = target.href;
            } catch {
              setLinkError(
                "Enter a label and a link that starts with https://.",
              );
              return;
            }
            setLinkError(null);
            dispatch({
              type: "addAttachment",
              itemId: item.id,
              label: linkLabel.trim(),
              url,
              linkType,
            });
            setLinkLabel("");
            setLinkUrl("");
            setLinkType("other");
            setAddingLink(false);
          }}
        >
          <input
            value={linkLabel}
            onChange={(event) => setLinkLabel(event.target.value)}
            placeholder="Link label"
            aria-label="Link label"
            required
          />
          <input
            type="text"
            inputMode="url"
            autoComplete="url"
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            placeholder="https://…"
            aria-label="HTTPS link"
            required
          />
          <OrganatoSelect
            ariaLabel="Link type"
            options={[
              { value: "reference", label: "Reference" },
              { value: "brief", label: "Brief" },
              { value: "rubric", label: "Rubric" },
              {
                value: "working_document",
                label: "Working document",
              },
              { value: "other", label: "Other" },
            ]}
            value={linkType}
            onChange={(value) => setLinkType(value as typeof linkType)}
          />
          <div>
            <button type="submit">Add link</button>
            <button type="button" onClick={() => setAddingLink(false)}>
              Cancel
            </button>
          </div>
          {linkError ? (
            <p className="settings-inline-error" role="alert">
              {linkError}
            </p>
          ) : null}
        </form>
      ) : (
        <div className="attachment-actions">
          <button
            className="text-button"
            onClick={() => {
              setLinkError(null);
              setAddingLink(true);
            }}
          >
            Add link
          </button>
          <button
            className="text-button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? "Uploading…" : "Upload file"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            aria-label="Upload a file attachment"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadFile(file);
            }}
          />
        </div>
      )}
    </section>
  );
}
