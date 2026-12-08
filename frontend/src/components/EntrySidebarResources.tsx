import { CaretRightOutlined, DownloadOutlined, InfoCircleOutlined, LoadingOutlined, PauseOutlined } from "@ant-design/icons";
import { Button, Card, Dropdown, Flex, Popover, Typography } from "antd";
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import { storageUrl, type DirectoryItem, type FileItem } from "../api";
import cassetteIconUrl from "../assets/cassette.svg?no-inline";
import { useTapeDownloads, type TapeDownloads } from "../hooks/useTapeDownloads";
import { useTapePlayer, type Playback } from "../hooks/useTapePlayer";
import { formatBytes } from "../lib/format";
import { entryPlayLocation } from "../lib/playRoute";
import { canPlayWav, turboTapeUnavailableReason, type TapeMode } from "../lib/tapeAudio";

const PAGE_SIZE = 50;

type Props = {
  directories: DirectoryItem[];
  files: FileItem[];
  entryPath: string;
  isPlayable: (file: FileItem) => boolean;
};

type ListRow =
  | { kind: "parent"; path: string }
  | { kind: "dir"; name: string; path: string }
  | { kind: "file"; file: FileItem };

function parentPath(path: string): string | null {
  const i = path.lastIndexOf("/");
  if (i < 0) return null;
  return path.slice(0, i);
}

function PaginatedSection({
  title,
  total,
  page,
  totalPages,
  onPrev,
  onNext,
  children,
}: {
  title: string;
  total: number;
  page: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  children: React.ReactNode;
}) {
  return (
    <Card size="small" style={{ background: "var(--ant-color-fill-quaternary)" }}>
      <Flex justify="space-between" align="center">
        <Typography.Text type="secondary" style={{ textTransform: "uppercase", fontSize: 12 }}>
          {title}
        </Typography.Text>
        {total > PAGE_SIZE && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {total}
          </Typography.Text>
        )}
      </Flex>
      <div style={{ marginTop: 12 }}>{children}</div>
      {totalPages > 1 && (
        <Flex justify="space-between" align="center" style={{ marginTop: 16 }}>
          <Button size="small" disabled={page === 0} onClick={onPrev}>
            Prev
          </Button>
          <Typography.Text type="secondary">
            {page + 1} / {totalPages}
          </Typography.Text>
          <Button size="small" disabled={page >= totalPages - 1} onClick={onNext}>
            Next
          </Button>
        </Flex>
      )}
    </Card>
  );
}

function FileInfoContent({ file }: { file: FileItem }) {
  const size = formatBytes(file.size);
  return (
    <Flex vertical gap={4} style={{ maxWidth: 320 }}>
      <Typography.Text>
        Size: {size ?? "-"}
      </Typography.Text>
      <div>
        <Typography.Text>SHA256:</Typography.Text>
        {file.sha256 ? (
          <Typography.Text
            code
            copyable
            style={{ display: "block", wordBreak: "break-all" }}
          >
            {file.sha256}
          </Typography.Text>
        ) : (
          <Typography.Text> -</Typography.Text>
        )}
      </div>
    </Flex>
  );
}

const tapeModes = [
  { mode: "normal", label: "Regular" },
  { mode: "turbo", label: "Turbo" },
] as const;

function CassetteIcon() {
  return (
    <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24">
      <use href={`${cassetteIconUrl}#cassette`} />
    </svg>
  );
}

function CassetteMenu({
  file, url, open, onOpenChange, playback, onPlay, downloads,
}: {
  file: FileItem;
  url: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playback: Playback | null;
  onPlay: (mode: TapeMode) => void;
  downloads: TapeDownloads;
}) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const didFocusOnOpen = useRef(false);
  useLayoutEffect(() => {
    if (!open) didFocusOnOpen.current = false;
  }, [open]);
  const focusCassetteAction = useCallback((button: HTMLButtonElement | HTMLAnchorElement | null) => {
    // The popup can mount after opening and reattach its button ref on updates.
    if (!button || didFocusOnOpen.current) return;
    didFocusOnOpen.current = true;
    button.focus({ preventScroll: true });
  }, []);
  const { filename } = file;
  // A zero size without a checksum can mean the server could not stat the file.
  const size = file.size === 0 && !file.sha256 ? undefined : file.size;
  const turboReason = turboTapeUnavailableReason(filename, size);
  const tape = playback?.url === url ? playback : null;
  const activeMode = tape?.mode === "turbo" ? "Turbo" : "Regular";
  const activity = tape?.phase === "preparing" ? ` (preparing ${activeMode})`
    : tape?.phase === "playing" ? ` (playing ${activeMode})` : "";
  const closeOnEscape = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    onOpenChange(false);
    trigger.current?.focus();
  };

  function renderMode(mode: TapeMode, label: string) {
    const phase = tape?.mode === mode ? tape.phase : undefined;
    const action = phase === "preparing" ? "Cancel preparing" : phase === "playing" ? "Stop" : "Play";
    const icon = phase === "preparing" ? <LoadingOutlined /> : phase === "playing" ? <PauseOutlined />
      : <CaretRightOutlined />;
    const reason = mode === "turbo" ? turboReason : undefined;
    const reasonId = reason ? `${panelId}-turbo-reason` : undefined;
    const download = downloads.status(url, mode);
    return (
      <Flex key={mode} vertical gap={4}>
        <Flex gap={4}>
          <Button
            size="small"
            style={{ flex: 1 }}
            ref={mode === "normal" ? focusCassetteAction : undefined}
            aria-label={`${action} ${label} tape audio: ${filename}`}
            aria-describedby={reasonId}
            disabled={!!reason && phase !== "preparing" && phase !== "playing"}
            icon={icon}
            onClick={() => onPlay(mode)}
          >
            {label}
          </Button>
          <Button
            size="small"
            aria-label={`Download ${label} WAV: ${filename}`}
            aria-describedby={reasonId}
            aria-busy={download?.phase === "preparing"}
            aria-disabled={download?.phase === "preparing" || undefined}
            disabled={!!reason}
            icon={download?.phase === "preparing" ? <LoadingOutlined /> : <DownloadOutlined />}
            onClick={() => downloads.start({ url, filename, mode })}
          />
        </Flex>
        {reason && <Typography.Text id={reasonId} type="secondary">{reason}</Typography.Text>}
        {tape?.mode === mode && tape.phase === "error" && (
          <Typography.Text role="alert" type="danger">{label} playback: {tape.message}</Typography.Text>
        )}
        {download?.phase === "error" && (
          <Typography.Text role="alert" type="danger">{label} WAV download: {download.message}</Typography.Text>
        )}
      </Flex>
    );
  }

  return (
    <Dropdown
      trigger={["click"]}
      placement="topRight"
      open={open}
      onOpenChange={onOpenChange}
      destroyOnHidden
      popupRender={() => open && (
        <Flex
          id={panelId}
          role="dialog"
          aria-label={`Cassette audio: ${filename}`}
          vertical
          gap={8}
          style={{
            width: "min(140px, calc(100vw - 24px))",
            boxSizing: "border-box",
            padding: 12,
            background: "var(--ant-color-bg-elevated)",
            borderRadius: "var(--ant-border-radius-lg)",
            boxShadow: "var(--ant-box-shadow-secondary)",
          }}
          onKeyDown={(event) => {
            // This is a dialog with buttons, not a menu with arrow-key navigation.
            if (event.key === "Tab") event.stopPropagation();
            closeOnEscape(event);
          }}
        >
          <Typography.Text strong>Cassette audio</Typography.Text>
          {tapeModes.map(({ mode, label }) => renderMode(mode, label))}
        </Flex>
      )}
    >
      <Button
        ref={trigger}
        size="small"
        aria-label={`Cassette: ${filename}${activity}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        icon={tape?.phase === "preparing" ? <LoadingOutlined />
          : tape?.phase === "playing" ? <PauseOutlined /> : <CassetteIcon />}
        onKeyDown={closeOnEscape}
      />
    </Dropdown>
  );
}

export default function EntrySidebarResources({
  directories,
  files,
  entryPath,
  isPlayable,
}: Props) {
  const navigate = useNavigate();
  const { playback, toggle } = useTapePlayer();
  const downloads = useTapeDownloads();
  const [openTapeUrl, setOpenTapeUrl] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const parent = parentPath(entryPath);
  const nonImageFiles = useMemo(() => files.filter((f) => !f.is_image), [files]);

  const rows = useMemo(() => {
    const items: ListRow[] = [];
    if (parent != null) {
      items.push({ kind: "parent", path: parent });
    }
    for (const dir of directories) {
      items.push({ kind: "dir", name: dir.name, path: dir.path });
    }
    for (const file of nonImageFiles) {
      items.push({ kind: "file", file });
    }
    return items;
  }, [parent, directories, nonImageFiles]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  function changePage(delta: number) {
    setOpenTapeUrl(null);
    setPage(safePage + delta);
  }

  if (rows.length === 0) return null;

  return (
    <PaginatedSection
      title="Files"
      total={rows.length}
      page={safePage}
      totalPages={totalPages}
      onPrev={() => changePage(-1)}
      onNext={() => changePage(1)}
    >
      <Flex vertical>
        {visibleRows.map((row, index) => {
          const rowStyle: React.CSSProperties = {
            padding: "8px 0",
            borderBlockEnd:
              index < visibleRows.length - 1 ? "1px solid var(--ant-color-split)" : undefined,
          };

          if (row.kind === "parent" || row.kind === "dir") {
            const label = row.kind === "parent" ? ".." : row.name;
            return (
              <div key={`${row.kind}-${row.path}`} style={rowStyle}>
                <RouterLink to={`/${row.path}`}>{label}</RouterLink>
              </div>
            );
          }

          const { file } = row;
          const rowKey = file.filepath || file.filename;
          const href = storageUrl(file.filepath || `${entryPath}/${file.filename}`);
          return (
            <Flex
              key={rowKey}
              vertical
              gap={4}
              style={rowStyle}
            >
              <Flex justify="space-between" align="center" gap={8}>
                <a
                  href={href}
                  download={file.filename}
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
                >
                  {file.filename}
                </a>
                <Flex gap={4} align="center" style={{ flexShrink: 0 }}>
                  <Popover
                    trigger="click"
                    title="File info"
                    content={<FileInfoContent file={file} />}
                  >
                    <Button size="small" icon={<InfoCircleOutlined />} aria-label="File info" />
                  </Popover>
                  {canPlayWav(file.filename) && (
                    <CassetteMenu
                      file={file}
                      url={href}
                      open={openTapeUrl === href}
                      onOpenChange={(open) => {
                        setOpenTapeUrl((current) => open ? href : current === href ? null : current);
                      }}
                      playback={playback}
                      onPlay={(mode) => toggle({ url: href, filename: file.filename, mode })}
                      downloads={downloads}
                    />
                  )}
                  {isPlayable(file) && (
                    <Button
                      size="small"
                      type="primary"
                      onClick={() => navigate(entryPlayLocation(entryPath, file.filename))}
                    >
                      Run
                    </Button>
                  )}
                </Flex>
              </Flex>
            </Flex>
          );
        })}
      </Flex>
    </PaginatedSection>
  );
}
