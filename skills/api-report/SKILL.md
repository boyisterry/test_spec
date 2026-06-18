---
name: api-report
description: pytest + Allure 测试报告环境校验与生成。当用户需要校验 Java/allure 依赖、生成或查看接口/UI pytest Allure 报告时触发。统一维护 allure generate/open 命令、默认端口和平台差异。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# Allure 测试报告 Skill

管理 Allure 报告的完整生命周期：环境校验 → 执行测试 → 生成报告 → 预览报告。

---

## 一、环境校验

执行测试和生成报告前，必须校验以下依赖：

| 依赖项 | 校验方式 | 不满足时处理 |
|--------|----------|-------------|
| Java 运行时 | `java -version` 或检查 `JAVA_HOME` | 提示安装 JDK 并设置 `JAVA_HOME` |
| allure CLI | macOS/Linux: `allure --version`；Windows PowerShell: `allure.cmd --version` | 执行 `npm install -g allure-commandline` 安装 |
| 命令选择 | macOS/Linux 使用 `allure`；Windows PowerShell 使用 `allure.cmd` | 其他 skill 不得自行维护 Allure 命令 |
| pytest + allure-pytest | `pip show allure-pytest` | 执行 `pip install allure-pytest` |

### 校验脚本

```python
import shutil, subprocess

def check_java():
    java_home = os.environ.get("JAVA_HOME")
    if java_home and os.path.isdir(java_home):
        return True
    try:
        subprocess.run(["java", "-version"], capture_output=True, check=True)
        return True
    except Exception:
        return False

def check_allure():
    return shutil.which("allure") or shutil.which("allure.cmd")
```

---

## 二、生成报告

> `api-report` 是 Allure HTML 报告命令的唯一事实源。其他 skill 只负责产生 `allure-results/`，需要生成或打开 HTML 报告时必须读取本 skill。

### 统一约定

- 结果目录：`./allure-results`
- HTML 输出目录：`./allure-report`
- 生成报告必须带 `--clean`
- 默认预览端口：`8080`
- macOS/Linux 使用 `allure`；Windows PowerShell 使用 `allure.cmd`

### 2.1 执行测试并收集结果

```bash
python -m pytest tests/ -v --alluredir=./allure-results
```

### 2.2 macOS / Linux

```bash
allure generate ./allure-results -o ./allure-report --clean
allure open ./allure-report -p 8080
```

### 2.3 Windows PowerShell

```bash
$env:JAVA_HOME="C:\Program Files\Java\jdk1.8.0_201"
allure.cmd generate ./allure-results -o ./allure-report --clean
allure.cmd open ./allure-report -p 8080
```

预览地址：`http://127.0.0.1:8080`

---

## 三、常见问题

| 问题 | 原因 | 解决方案 |
|------|------|----------|
| `allure: 无法加载文件 .ps1，因为在此系统上禁止运行脚本` | PowerShell 执行策略限制 | 使用 `allure.cmd` 替代 `allure` |
| `JAVA_HOME is set to an invalid directory` | JAVA_HOME 路径错误 | 检查并修正 JAVA_HOME 指向有效 JDK 路径 |
| `allure: command not found` | allure 未安装或不在 PATH | `npm install -g allure-commandline` 安装 |
| 清华镜像源找不到 allure-commandline | 镜像未同步该包 | 使用官方源 `--registry https://registry.npmjs.org/` |

---

## 工作流

```
1. 环境校验：检查 Java、allure CLI、allure-pytest 是否可用
2. 执行测试：pytest --alluredir=./allure-results
3. 生成报告：macOS/Linux 用 `allure generate ./allure-results -o ./allure-report --clean`；Windows 用 `allure.cmd generate ./allure-results -o ./allure-report --clean`
4. 预览报告：macOS/Linux 用 `allure open ./allure-report -p 8080`；Windows 用 `allure.cmd open ./allure-report -p 8080`
```
