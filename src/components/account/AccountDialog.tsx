import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Account, Region } from "@/types/account";
import { Eye, EyeOff, Loader2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TagBadge } from "@/components/account/TagBadge";
import { REGIONS } from "@/constants/game";
import { describeRiotError, fetchSummonerData } from "@/lib/riot-api";
import { useToast } from "@/hooks/use-toast";

interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: Account;
  onSave: (account: Account) => void | Promise<void>;
  existingTags?: string[];
}

interface FormState {
  summonerName: string;
  accountName: string;
  region: Region;
  login: string;
  password: string;
  notes: string;
  tags: string[];
}

const EMPTY: FormState = { summonerName: "", accountName: "", region: "EUW", login: "", password: "", notes: "", tags: [] };

const SUGGESTED_TAGS = ["Main", "Smurf", "Shared", "Flex only", "Decay watch"];

export function AccountDialog({ open, onOpenChange, account, onSave, existingTags = [] }: AccountDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<{ name: string; iconUrl: string; level: number; rank: string } | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(
      account
        ? {
            summonerName: account.summonerName,
            accountName: account.accountName ?? "",
            region: account.region,
            login: account.login,
            password: account.password,
            notes: account.notes ?? "",
            tags: account.tags ?? [],
          }
        : EMPTY,
    );
    setPreview(null);
    setShowPassword(false);
    setTagInput("");
  }, [account, open]);

  const riotIdValid = useMemo(() => /^.{3,16}#.{2,5}$/.test(form.summonerName.trim()), [form.summonerName]);
  const canSubmit = form.summonerName.trim().length > 0 && form.login.trim().length > 0 && form.password.length > 0 && !saving;

  const suggestions = useMemo(() => {
    const pool = [...new Set([...existingTags, ...SUGGESTED_TAGS])];
    return pool.filter((t) => !form.tags.some((x) => x.toLowerCase() === t.toLowerCase())).slice(0, 6);
  }, [existingTags, form.tags]);

  const addTag = (raw: string) => {
    const tag = raw.trim().replace(/\s+/g, " ").slice(0, 20);
    if (!tag) return;
    if (form.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      setTagInput("");
      return;
    }
    setForm((f) => ({ ...f, tags: [...f.tags, tag] }));
    setTagInput("");
  };

  const onTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagInput);
    } else if (event.key === "Backspace" && tagInput === "" && form.tags.length > 0) {
      setForm((f) => ({ ...f, tags: f.tags.slice(0, -1) }));
    }
  };

  const handleCheck = async () => {
    if (!form.summonerName.trim()) {
      toast({ title: "Enter a Riot ID first", description: "Use the name#tag format, for example Faker#KR1.", variant: "destructive" });
      return;
    }
    setChecking(true);
    try {
      const data = await fetchSummonerData(form.summonerName.trim(), form.region);
      setPreview({
        name: data.summonerName,
        iconUrl: data.iconUrl,
        level: data.summonerLevel,
        rank: data.soloRankTier === "Unranked" ? "Unranked" : `${data.soloRankTier.charAt(0)}${data.soloRankTier.slice(1).toLowerCase()} ${data.soloRankDivision ?? ""} · ${data.soloLeaguePoints} LP`,
      });
      setForm((f) => ({ ...f, summonerName: data.summonerName }));
    } catch (error) {
      const desc = describeRiotError(error);
      setPreview(null);
      toast({ title: desc.title, description: desc.description, variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    const now = new Date().toISOString();
    const saved: Account = {
      ...(account ?? { rankTier: "Unranked", gamesCount: 0, createdAt: now }),
      id: account?.id ?? crypto.randomUUID(),
      summonerName: form.summonerName.trim(),
      accountName: form.accountName.trim(),
      region: form.region,
      login: form.login.trim(),
      password: form.password,
      notes: form.notes.trim() || undefined,
      tags: form.tags,
      updatedAt: now,
      rankTier: account?.rankTier ?? "Unranked",
      gamesCount: account?.gamesCount ?? 0,
      createdAt: account?.createdAt ?? now,
      // A changed Riot ID or region invalidates the stored PUUID
      puuid: account && account.summonerName.toLowerCase() === form.summonerName.trim().toLowerCase() && account.region === form.region ? account.puuid : undefined,
    };
    if (preview && !account) saved.iconUrl = preview.iconUrl;
    setSaving(true);
    try {
      await onSave(saved);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display">{account ? "Edit account" : "Add an account"}</DialogTitle>
          <DialogDescription>
            {account ? "Credentials stay encrypted on this machine." : "Rank, level and icon are fetched from the Riot API after saving."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
          {/* Identity */}
          <section className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <div className="space-y-1.5">
                <Label htmlFor="summonerName">Riot ID</Label>
                <div className="flex gap-2">
                  <Input
                    id="summonerName"
                    value={form.summonerName}
                    onChange={(e) => setForm((f) => ({ ...f, summonerName: e.target.value }))}
                    placeholder="Name#TAG"
                    required
                    autoFocus={!account}
                    spellCheck={false}
                  />
                  <Button type="button" variant="outline" onClick={handleCheck} disabled={checking || !form.summonerName.trim()} title="Look the account up on the Riot API">
                    {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    Check
                  </Button>
                </div>
                {!riotIdValid && form.summonerName.length > 0 && <p className="text-xs text-warning">Use the name#tag format, e.g. Faker#KR1.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="region">Region</Label>
                <Select value={form.region} onValueChange={(v) => setForm((f) => ({ ...f, region: v as Region }))}>
                  <SelectTrigger id="region">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REGIONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {preview && (
              <div className="flex items-center gap-3 rounded-lg border border-win/30 bg-win/10 px-3 py-2 text-sm">
                <img src={preview.iconUrl} alt="" className="h-9 w-9 rounded-full border border-border" />
                <div className="min-w-0 leading-tight">
                  <div className="truncate font-medium">{preview.name}</div>
                  <div className="text-xs text-muted-foreground">
                    Level {preview.level} · {preview.rank}
                  </div>
                </div>
                <span className="ml-auto text-xs font-medium text-win">Found</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="accountName">Label</Label>
              <Input id="accountName" value={form.accountName} onChange={(e) => setForm((f) => ({ ...f, accountName: e.target.value }))} placeholder="Main, Smurf, Duo account…" />
            </div>
          </section>

          {/* Credentials */}
          <section className="space-y-3 rounded-lg border border-border bg-background/40 p-3">
            <p className="eyebrow">Riot client credentials</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="login">Username</Label>
                <Input id="login" value={form.login} onChange={(e) => setForm((f) => ({ ...f, login: e.target.value }))} required autoComplete="off" spellCheck={false} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    required
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1 h-8 w-8 text-muted-foreground"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Used only by one-click login. Encrypted with a key tied to this computer.</p>
          </section>

          {/* Tags & notes */}
          <section className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tags">Tags</Label>
              <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                {form.tags.map((tag) => (
                  <TagBadge key={tag} tag={tag} onRemove={() => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))} />
                ))}
                <input
                  id="tags"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={onTagKeyDown}
                  onBlur={() => addTag(tagInput)}
                  placeholder={form.tags.length === 0 ? "Add a tag and press Enter" : ""}
                  className="min-w-[120px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </div>
              {suggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>Suggestions:</span>
                  {suggestions.map((tag) => (
                    <button key={tag} type="button" onClick={() => addTag(tag)} className="rounded-md border border-border px-1.5 py-0.5 hover:border-primary hover:text-foreground">
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Email used, security answers, who else uses it…" rows={3} />
            </div>
          </section>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {account ? "Save changes" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
