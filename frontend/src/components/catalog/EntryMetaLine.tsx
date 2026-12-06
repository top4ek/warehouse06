import { Typography } from "antd";
import { formatDate } from "../../lib/format";

type Props = {
  createdAt?: string;
  updatedAt?: string;
  platform?: string;
  entryCount?: number;
  authorMode?: boolean;
};

export default function EntryMetaLine({
  createdAt,
  updatedAt,
  platform,
  entryCount,
  authorMode,
}: Props) {
  const added = formatDate(createdAt);
  const updated = formatDate(updatedAt);
  const parts: string[] = [];

  if (authorMode && entryCount != null) {
    parts.push(`${entryCount} ${entryCount === 1 ? "work" : "works"}`);
  } else if (platform) {
    parts.push(platform);
  }
  if (added) parts.push(`Added ${added}`);
  if (updated) parts.push(`Updated ${updated}`);

  if (parts.length === 0) return null;

  return (
    <Typography.Text type="secondary" ellipsis>
      {parts.join(" · ")}
    </Typography.Text>
  );
}
