import type { ReactNode } from 'react';
import { Focus, Image as ImageIcon, Volume2 } from 'lucide-react';
import type { SkinMeta } from '../../types/game';

/** 贴图槽位（与 SkinMaps 的音符类型键一致）。 */
const NOTE_SLOTS = ['tap', 'touch', 'slide'] as const;
/** 逐音符类型的投影贴图槽位（旧键 `projection` 单独处理）。 */
const PROJ_SLOTS = ['projTap', 'projTouch', 'projSlide'] as const;

/** 翻译函数（与 useI18n 的 t 兼容，本文件保持纯展示、不接 context）。 */
type TFn = (key: string, vars?: Record<string, string | number>) => string;

/** 统计皮肤包自带的资源槽位，只列出存在的项。 */
function assetTags(meta: SkinMeta): { texture: string[]; projection: string[]; sound: string[] } {
  const maps = meta.maps ?? {};
  const sounds = meta.sounds ?? {};
  return {
    texture: NOTE_SLOTS.filter((k) => Boolean(maps[k])),
    projection: [
      ...PROJ_SLOTS.filter((k) => Boolean(maps[k])).map((k) => k.slice(4).toLowerCase()),
      ...(maps.projection ? ['*'] : []),
    ],
    sound: NOTE_SLOTS.filter((k) => Boolean(sounds[k])),
  };
}

/** 资源标签小药丸：图标 + 槽位名，完整说明放 title（窄侧栏下不占宽）。 */
function Tag({ icon, label, title }: { icon: ReactNode; label: string; title: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-0.5 rounded border border-white/10 bg-white/[0.06] px-1 py-[1px] text-[9px] leading-none text-slate-300"
    >
      {icon}
      {label}
    </span>
  );
}

/** 一行标签：贴图（tap/touch/slide）、投影（projTap/…/projection）、打击音（tap/touch/slide）。 */
export function SkinTags({ skin, t }: { skin: SkinMeta; t: TFn }) {
  const tags = assetTags(skin);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.texture.length > 0 && (
        <Tag
          icon={<ImageIcon size={9} />}
          label={`${t('skin.tags.texture')} ${tags.texture.join('·')}`}
          title={t('skin.tags.texture')}
        />
      )}
      {tags.projection.length > 0 && (
        <Tag
          icon={<Focus size={9} />}
          label={`${t('skin.tags.projection')} ${tags.projection
            .map((p) => (p === '*' ? t('skin.tags.shared') : p))
            .join('·')}`}
          title={t('skin.tags.projection')}
        />
      )}
      {tags.sound.length > 0 && (
        <Tag
          icon={<Volume2 size={9} />}
          label={`${t('skin.tags.sound')} ${tags.sound.join('·')}`}
          title={t('skin.tags.sound')}
        />
      )}
    </div>
  );
}

export default SkinTags;
