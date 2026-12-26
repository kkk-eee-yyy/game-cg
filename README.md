# 机神 · 烬　CINERIS

群星熄灭后的第三百年。一位旅人走进圣堂，带来最后一粒火种。

![机神在云海上举剑，身后的光环与黑日重合](media/cineris.jpg)

**游戏 CG 优化版**　·　1 分 50 秒　·　中英字幕　·　立体声

## 观看

- **[下载 1080p 成片](https://github.com/kkk-eee-yyy/game-cg/releases/download/v1.0.0/CINERIS-1080p.mp4)**　MP4 视频，1920 × 1080，24 帧/秒。
- **[下载离线放映页](https://github.com/kkk-eee-yyy/game-cg/releases/download/v1.0.0/CINERIS.html)**　用支持 WebGL 2 的 Chrome 或 Edge 打开，选好画质后点击「开始放映」。配乐和场景均已内嵌。
- 下载仓库后，也可以直接打开 `docs/index.html`。若播放不流畅，选择「流畅」画质或使用 MP4。

按空格暂停或继续，方向键前后跳转 5 秒，按住 Shift 再按方向键微调 1 秒。M 切换静音，F 切换全屏。

## 镜头

| 时间 | 画面 |
| --- | --- |
| 00:03 | 镜头穿过圣堂的薄雾，露出跪在祭坛上的机神。 |
| 00:23 | 剑上的誓言掠过一线暖光。 |
| 00:37 | 旅人举起提灯，火种飞向胸核。 |
| 00:49 | 两次心跳后，机神睁眼，背环展开。 |
| 01:05 | 机神起身踏地，震动传到花草与落石。 |
| 01:15 | 符文依次点亮，剑尖脱离祭坛。 |
| 01:35 | 机神在黑日前举剑。片名淡出后，镜头回到圣堂。 |

## 本地开发

使用 Node.js 和 npm。在项目根目录运行以下命令，开发环境使用 Node.js 24 验证过。

```sh
npm ci
npm run dev
```

```sh
npm run check
npm run build
```

构建产物为 `dist/index.html`。更新离线放映页时，将该文件复制到 `docs/index.html`。

`src/cg/timeline.ts` 定义分镜和字幕，`director.ts` 控制镜头、角色动作和灯光，`dawn.ts` 负责空灯与水面的收尾镜头。播放器读取 `src/assets/cineris-score.mp3`。修改 `score.ts` 后需要重新渲染音轨，构建命令只打包已有音频。

