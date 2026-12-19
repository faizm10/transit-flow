"use client";

import { useState, useTransition, useEffect } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Bug, Loader2, CheckCircle2, ExternalLink } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function BugReportModal({ open, onClose }: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [page, setPage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ issueUrl: string; issueNumber: number } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Auto-fill current page URL on open
  useEffect(() => {
    if (open) {
      setPage(window.location.href);
      setTitle("");
      setDescription("");
      setError(null);
      setResult(null);
    }
  }, [open]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { setError("Please give the bug a short title."); return; }
    setError(null);

    startTransition(async () => {
      const res = await fetch("/api/bug-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), description: description.trim(), page }),
      });
      const data = await res.json() as { ok?: boolean; issueUrl?: string; issueNumber?: number; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      setResult({ issueUrl: data.issueUrl!, issueNumber: data.issueNumber! });
    });
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <header className="flex items-center gap-2 border-b border-border px-6 py-4">
          <Bug className="size-4 text-muted-foreground" aria-hidden />
          <DialogTitle>Report a bug</DialogTitle>
        </header>
        {result ? (
          <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <CheckCircle2 className="size-10 text-brand" aria-hidden />
            <div>
              <p className="font-semibold">Bug reported. Thank you!</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Issue #{result.issueNumber} has been created on GitHub.
              </p>
            </div>
            <a href={result.issueUrl} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
              View issue <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <Button variant="outline" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm text-muted-foreground">
              Found something broken? Fill this out and we&apos;ll look into it. No account needed.
            </p>
            <TextInput
              label="What went wrong?"
              value={title}
              onChange={(value) => setTitle(value.slice(0, 200))}
              placeholder="e.g. Map doesn't load on mobile"
              isRequired
              hasAutoFocus
              width="100%"
            />
            <TextArea
              label="Steps to reproduce"
              isOptional
              value={description}
              onChange={(value) => setDescription(value.slice(0, 5000))}
              rows={4}
              placeholder="What did you do, and what did you expect to happen?"
              width="100%"
            />
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Submit report
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
