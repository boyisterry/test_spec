---
name: api-report
description: Allure 测试报告环境校验与生成。当用户需要校验 Java/allure 依赖、生成或查看接口测试报告时触发。覆盖 allure generate/open 全流程。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Allure 测试报告 Skill

管理 Allure 报告的完整生命周期：环境校验 → 执行测试 → 生成报告 → 预览报告。

---

## 一、环境校验

执行测试和生成报告前，必须校验以下依赖：

| 依赖项 | 校验方式 | 不满足时处理 |
|--------|----------|-------------|
| Java 运行时 | `java -version` 或检查 `JAVA_HOME` | 提示安装 JDK 并设置 `JAVA_HOME` |
| allure CLI | `allure --version` 或 `allure.cmd --version` | 执行 `npm install -g allure-commandline` 安装 |
| PowerShell 执行策略 | `allure.cmd` 替代 `allure` 避免脚本执行限制 | 使用 `.cmd` 后缀绕过 |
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

### 2.1 执行测试并收集结果

```bash
# PowerShell
$env:JAVA_HOME="C:\Program Files\Java\jdk1.8.0_201"
python -m pytest tests/ -v --alluredir=./allure-results
```

### 2.2 生成 Allure HTML 报告

```bash
# PowerShell（使用 .cmd 绕过执行策略限制）
$env:JAVA_HOME="C:\Program Files\Java\jdk1.8.0_201"
allure.cmd generate ./allure-results -o ./allure-report
```

### 2.3 启动本地预览服务器

```bash
# PowerShell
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
3. 生成报告：allure.cmd generate ./allure-results -o ./allure-report
4. 预览报告：allure.cmd open ./allure-report -p 8080
```
