import { describe, expect, it } from 'vitest';
import { dirOfUrl, isFetchableAssetBase, resolveAssetPath } from '../storyboardAssets';

/**
 * 故事板歌曲目录相对资源解析（§3.7 v3）。
 * 关键约束：blob URL 无法解析相对路径（zip / 本地库歌曲的 story.js 就是 blob），
 * 所以拼接必须由宿主做；且不能允许 `..` 越出歌曲目录。
 */
describe('resolveAssetPath', () => {
  const base = 'https://cdn.example.com/beatmaps/From_Phigros/Verrückt';
  const encodedBase = 'https://cdn.example.com/beatmaps/From_Phigros/Verr%C3%BCckt';

  it('相对路径拼到歌曲目录下（非 ASCII 路径按 UTF-8 编码）', () => {
    expect(resolveAssetPath('noise-domains.json', base)).toBe(`${encodedBase}/noise-domains.json`);
  });

  it('容忍多余的斜杠（./ 与 // 与结尾 /）', () => {
    expect(resolveAssetPath('./sub/a.json', `${base}/`)).toBe(`${encodedBase}/sub/a.json`);
  });

  it('绝对地址原样透传（允许故事板引用站外资源）', () => {
    expect(resolveAssetPath('https://x.test/a.json', base)).toBe('https://x.test/a.json');
    expect(resolveAssetPath('blob:http://localhost/uuid', base)).toBe('blob:http://localhost/uuid');
    expect(resolveAssetPath('idb://abc', base)).toBe('idb://abc');
  });

  it('拒绝越出歌曲目录（..）', () => {
    expect(() => resolveAssetPath('../../secret.json', base)).toThrow(/不得越出歌曲目录/);
    expect(() => resolveAssetPath('sub/../../x.json', base)).toThrow(/不得越出歌曲目录/);
  });

  it('无基址（zip 导入的本地库歌曲）→ 抛出可读原因', () => {
    expect(() => resolveAssetPath('a.json', '')).toThrow(/没有可用的目录基址/);
  });

  it('空路径 → 抛错（调用方应先判可选资源）', () => {
    expect(() => resolveAssetPath('', base)).toThrow(/资源路径为空/);
  });
});

/**
 * 基址可fetch 性校验（§3.7 v3 的前置门槛）。
 *
 * 回归背景：这里原先只放行 `http(s)|blob`，而清单规范化（`beatmapLoader.abs`）
 * 产出的是**根相对路径** `/beatmaps/...` —— 同源且完全可fetch，却被误判成
 * "没有可用基址"而 reject，故事板于是静默退回内置 3 域兜底数据。
 * 症状：改了 `noise-domains.json` 却完全没生效，且没有任何报错。
 */
describe('isFetchableAssetBase', () => {
  it('放行根相对路径（清单规范化的正常产物）', () => {
    expect(isFetchableAssetBase('/beatmaps/From_Phigros/Verrückt')).toBe(true);
    expect(isFetchableAssetBase('/')).toBe(true);
  });

  it('放行绝对地址与 blob', () => {
    expect(isFetchableAssetBase('https://cdn.test/beatmaps/x')).toBe(true);
    expect(isFetchableAssetBase('http://localhost:61616/beatmaps/x')).toBe(true);
    expect(isFetchableAssetBase('blob:http://localhost/uuid')).toBe(true);
  });

  it('拒绝 idb://（zip 导入的本地库歌曲，确实不可 fetch）', () => {
    expect(isFetchableAssetBase('idb://abc/def')).toBe(false);
  });

  it('拒绝空基址', () => {
    expect(isFetchableAssetBase('')).toBe(false);
  });
});

/**
 * 基址锚点：story.js 自身 URL 的目录。
 *
 * 回归背景：原实现从 `chartFile` 反推基址，而 chartFile 为空 / 不含斜杠时得到
 * 空串（实测 `base: ""`），于是所有 `api.assets` 请求都被判据拒绝 —— 症状是
 * "改了 noise-domains.json 完全没生效"。story.js 自己的地址才是正确锚点。
 */
describe('dirOfUrl', () => {
  it('取 story.js 所在目录（dev / 静态托管）', () => {
    expect(dirOfUrl('http://localhost:61616/beatmaps/From_Phigros/Verrückt/story.js')).toBe(
      'http://localhost:61616/beatmaps/From_Phigros/Verrückt',
    );
  });

  it('根相对路径同样可作锚点', () => {
    expect(dirOfUrl('/beatmaps/From_Phigros/Verrückt/story.js')).toBe('/beatmaps/From_Phigros/Verrückt');
  });

  it('剥掉查询串与 hash', () => {
    expect(dirOfUrl('https://cdn.test/bm/Song/story.js?v=2#x')).toBe('https://cdn.test/bm/Song');
  });

  it('blob / data 没有目录语义 → 空（须由宿主改走 idb）', () => {
    expect(dirOfUrl('blob:http://localhost:61616/6f1a-uuid')).toBe('');
    expect(dirOfUrl('data:text/javascript,export default 1')).toBe('');
  });

  it('空/无斜杠 → 空', () => {
    expect(dirOfUrl('')).toBe('');
    expect(dirOfUrl('   ')).toBe('');
    expect(dirOfUrl(undefined)).toBe('');
    expect(dirOfUrl('story.js')).toBe('');
    expect(dirOfUrl('/story.js')).toBe('');
  });

  it('锚点 + 相对路径 → 同目录文件（端到端拼接）', () => {
    const base = dirOfUrl('http://localhost:61616/beatmaps/From_Phigros/Verrückt/story.js');
    expect(resolveAssetPath('noise-domains.json', base)).toBe(
      'http://localhost:61616/beatmaps/From_Phigros/Verr%C3%BCckt/noise-domains.json',
    );
  });
});
