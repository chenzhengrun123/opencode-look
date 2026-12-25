# opencode-look

让 Claude Code 终端里的对话呈现 OpenCode 经典布局与深色配色，界面文字为简体中文。只改终端显示，不改任何对话内容；不联网、不执行命令、不读写文件。

完整说明与效果图请见仓库主页 [README.md](../README.md)。

## 安装

在 Claude Code 会话内安装：

```text
/plugin install opencode-look --marketplace chenzhengrun123/opencode-look
```

或通过命令行安装：

```bash
claude plugin marketplace add chenzhengrun123/opencode-look
claude plugin install opencode-look@opencode-look
```

## 特性与使用

- **用户消息**：整块深灰底，左侧紫色竖条，保留图片标记。
- **正文排版**：不加框，粗体橙色、行内代码绿色、列表符号桃色、标题紫色，表格画成完整方框，支持中文按字换行与代码语法高亮。
- **工具调用**：收成一行中文灰字（如 `+ 1 条命令、2 次编辑、2 次思考、3 次读取`）。点击可展开单条输出，按 `ctrl+o` 查看全部；报错红字提示；改动对比、授权框、提问框保持原生。
- **回合统计**：每轮结束显示 `Claude · Opus · 12.4 秒 · 52.1 tok/s`（速度含等待首字时间；恢复旧会话无记录时只写用时）。
- **深色主题**：在 `/theme` 中选择 **OpenCode 深色**。

## 致谢与许可

颜色、边距、空行和汇总顺序参考 [anomalyco/opencode](https://github.com/anomalyco/opencode)（MIT，提交 `a71447e7e9`）；改编自 [GarvitNangru/claude-code-mods](https://github.com/GarvitNangru/claude-code-mods) 的 `readable-layout`（MIT）；工具行画法参考 [hellosverre/claude-skins](https://github.com/hellosverre/claude-skins)（MIT），详见 [LICENSE](LICENSE)。

自测：`claude plugin validate .`、`claude plugin test .`
