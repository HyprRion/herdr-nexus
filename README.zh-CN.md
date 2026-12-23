# Herdr Nexus

[English](README.md) · [许可范围](LICENSE-SCOPE.md) · [安装指南](docs/INSTALL.md) · [组件与许可](THIRD-PARTY-NOTICES.md) · [发布检查](docs/RELEASE-REVIEW.md)

为超宽屏、多 Agent 并行开发和 SSH 工作打造的 Herdr Desktop 布局。

![Herdr Nexus](preview.png)

点击左下角橙色 Git 图标，在右侧打开 Git Graph。选择 Working Tree 查看文件变更：绿色 A 新增、橙色 M 修改、红色 D 删除、粉色 U 冲突。

预览用示例数据重绘，展示布局和控件。它不是安装完成后的实机验收截图。Herdr Nexus 是 HyprRion 维护的社区作品，与 Herdr、各 Agent 厂商没有隶属关系。

## 你会得到什么

- 左侧按工作空间和设备组织 Agent，只在侧栏显示状态灯。
- 中间让 Agent 并排显示，每个分屏都有独立标题栏、改名、历史和压缩按钮。
- 右侧集中放终端卡片、文件、Markdown、编辑器、Changes 和 Git Graph。
- 工作空间可固定，关完 Agent 后保留入口。Alt+Space 等宽排列当前分屏。
- Windows 与 SSH 文件树均有复制路径，Windows 客户端支持导入、上传和下载文件及文件夹。
- 本机与 SSH 启动入口会按目标设备查找 Agent。已配置的上下文来源可显示模型、用量、百分比和圆环。
- 沿用 Herdr 原生按钮、主题色和目录监听，支持窗口隐藏时暂停相关读取。

## 先决条件

| 项目 | 首版范围 |
| --- | --- |
| 桌面系统 | Windows，安装脚本需要 PowerShell 7.2+ |
| Herdr | 此导出在 App 0.1.21 API 上完成加载检查，其他版本需重新检查 |
| Core | 日常定制来源使用 Core 0.1.23，远端 Core 0.1.22 |
| 基本工具 | Git 与 Node.js，建议 Node.js 22.13+ |
| Agent | 在对应设备上自行安装并配置 Claude Code、Codex、OpenCode 或 Antigravity |
| SSH 文件传输 | Windows OpenSSH sftp，直连的 SSH 配置别名和远端读写权限 |

## 安装

下载并解压完整仓库或 Release 包，在 PowerShell 7 里进入该目录。

```powershell
.\install.ps1 -WhatIf
.\install.ps1
herdr-app do layout.switch --name herdr-nexus
```

脚本新建 Nexus 专用文件和快捷键区段。遇到已有 Nexus 组件会停止，安装前会把可能改动的按键文件保存到 Herdr 备份目录。不会自动切换你的布局。

仅复制布局无法获得全部功能。请看[安装指南](docs/INSTALL.md)，了解可选字体、图片粘贴和上下文集成。

## 字体和图标

界面字体随包附带 Noto Sans CJK SC Regular 2.004 及 OFL 许可。四个 Agent 的白底圆角图标也随包附带，基于 Herdr 提供的 LobeHub 图标改制，保留 MIT 署名。

终端沿用 JetBrainsLxgwNerdMono 字体名称，未安装时由 Herdr 回退到自带字体。该字体 v1.3 的内部 OFL 声明和项目“个人使用”表述有差异，因此仓库不存放它的二进制文件。用户可选择从作者发布页下载校验。

```powershell
.\install.ps1 -TerminalFont
```

许可核查详情和来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。品牌图形用于辨认对应工具，不代表厂商认可本项目。

## 使用边界

- 分屏标题栏是 Herdr pane header。底层仍保留 Herdr 的 tab 和 pane 结构。
- 改名发送 Agent 的原生命令，效果取决于 CLI 的支持情况。
- 用量需要 Agent 状态栏、Hook 或插件提供数据。没有配置来源时显示占位，不会自动获取。
- SSH 的上下文读取器需要部署到目标设备。本机 Antigravity 标题数据库监听只在本机启用。
- 会话恢复由社区 Revive 提供，单独安装和配置，本包不自动启用它的 Hook。
- 打开的会话、SSH 主机、Token、账户配置和个人工作空间不随包分发。
- 首版不能承诺跨平台及所有 Agent 版本兼容。已完成的检查和未完成的交互验证列在[发布检查](docs/RELEASE-REVIEW.md)。

## 卸载与更新

先在 Herdr 中切回其他布局，再执行。

```powershell
.\uninstall.ps1 -WhatIf
.\uninstall.ps1
```

脚本把 Nexus 布局和 Mod 移入备份目录，只移除本包仍保持原值的快捷键。可选的 Agent 配置由用户单独管理，卸载不会终止会话。更新时先备份本地修改，卸载旧副本后安装新版。

## 致谢与许可

从 v0.1.2 起，HyprRion 拥有版权的新增原创内容采用 [MITNC-1.0](LICENSE-MITNC-1.0)。该许可公开源码，第 2 条排除 Anthropic 等特定主体。独立用户为自身目的、非代表 Anthropic 使用时，仍可自行选择工具。此前已授予的 Apache-2.0 权利和第三方许可继续有效。

详见[许可范围](LICENSE-SCOPE.md)、[署名](NOTICE)和[第三方说明](THIRD-PARTY-NOTICES.md)。
