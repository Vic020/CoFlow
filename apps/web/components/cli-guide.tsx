"use client";

import Link from "next/link";
import { ArrowRight, Check, Copy, Download, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { DocsContents, DocsHeader, ModuleSupportLink } from "./docs-header";
import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import { publicDemo, repositoryURL } from "@/lib/runtime";
import { coflowSkillVersion } from "@/lib/skill-version";
import appPackage from "@/package.json";

const installerURL = "https://raw.githubusercontent.com/Vic020/CoFlow/main/scripts/install-cli.sh";
const installCommand = `curl --disable -fsSL --proto '=https' --proto-redir '=https' ${installerURL} | bash`;
const cliReference = `${repositoryURL}/blob/main/skills/coflow/references`;

const sections = [
  ["download", "下载与安装"],
  ["updates", "版本与更新"],
  ["connect", "连接团队"],
  ["commands", "常用命令"],
] as const;

function Command({ value, copyLabel }: { value: string; copyLabel?: string }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"ready" | "copied" | "failed">("ready");
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("ready"), 2400);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <>
      <div className="cli-snippet cli-install-command">
        <pre><code>{value}</code></pre>
        <Button variant="outline" size="sm" onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("copied");
          } catch {
            setStatus("failed");
          }
        }}>
          {status === "copied" ? <Check /> : <Copy />}
          <span aria-live="polite">{status === "copied" ? t("已复制") : copyLabel ?? t("复制")}</span>
        </Button>
      </div>
      {status === "failed" && <p role="status">{t("请选中内容手动复制。")}</p>}
    </>
  );
}

export function CLIGuide() {
  const { t } = useI18n();
  const toc = <DocsContents sections={sections.map(([id, title]) => ({id, title: t(title)}))} />;
  return (
    <div className="collaboration-docs">
      <DocsHeader page="cli" />
      <div className="docs-layout">
        <aside className="docs-toc">
          <p>{t("本页目录")}</p>
          {toc}
        </aside>
        <main className="docs-article cli-guide">
          <div className="docs-intro">
            <span>
              {t("本站版本 · CoFlow / CLI v{app} · Skill v{skill}", {
                app: appPackage.version,
                skill: coflowSkillVersion,
              })}
            </span>
            <h1>CoFlow CLI</h1>
            <p>
              {t(
                "在终端查看任务、提交进展、管理排期和查找团队知识。你和 Agent 使用同一套命令。",
              )}
            </p>
          </div>
          <details className="docs-mobile-toc">
            <summary>{t("本页目录")}</summary>
            {toc}
          </details>
          <article>
            <section aria-labelledby="download">
              <h2 id="download">{t("下载与安装")}</h2>
              <div className="cli-download">
                <div>
                  <strong>{t("预编译包")}</strong>
                  <p>
                    {t(
                      "在 GitHub Release 中查看 Linux x64 和 Apple Silicon macOS 的归档与 SHA-256 校验文件。附件以各版本页面为准。",
                    )}
                  </p>
                </div>
                <Button asChild size="sm">
                  <a className="cli-download-button" href={`${repositoryURL}/releases/latest`}>
                    <Download size={15} />
                    {t("查看发布附件")}
                  </a>
                </Button>
              </div>
              <h3>{t("安装脚本")}</h3>
              <p>
                {t(
                  "脚本校验发布包，安装到 ~/.coflow/bin，并为 Bash、Zsh 或 Fish 配置 PATH。安装后打开一个新终端。",
                )}
              </p>
              <p>
                <a
                  href={`${repositoryURL}/blob/main/scripts/install-cli.sh`}
                >
                  {t("查看安装脚本")}
                </a>
              </p>
              <Command value={installCommand} />
              <h3>{t("从源码安装")}</h3>
              <p>
                {t(
                  "在 CoFlow 仓库根目录运行。构建需要 Rust 1.83 或更新版本，安装后的 coflow 可独立运行。",
                )}
              </p>
              <Command value={'cargo install --path apps/cli --locked --root "$HOME/.coflow"'} />
              <p>
                <a href={`${repositoryURL}/blob/main/docs/CLI_RELEASE.md`}>
                  {t("查看归档校验说明")}
                </a>
              </p>
            </section>
            <section aria-labelledby="updates">
              <h2 id="updates">{t("版本与更新")}</h2>
              <p>
                {t("使用 CLI 时，默认每天最多检查一次新版本，自动更新通过官方脚本安装的 CLI 和已登记的原版 Skill。设置 COFLOW_AUTO_UPDATE=0 可关闭自动更新。")}
              </p>
              <Command value="coflow update check --json" copyLabel={t("复制检查命令")} />
              <Command value="coflow update apply" copyLabel={t("复制更新命令")} />
              <p className="docs-skill-note">
                {t("检查命令只对比本机版本与最新正式版。关闭自动更新后仍可手动更新。旧版 CLI 若不支持 update，请重新运行安装脚本。")}{" "}
                <a href={`${cliReference}/installation.md#updating-an-existing-installation`}>
                  {t("如何登记 Skill")}
                </a>
              </p>
            </section>
            <section aria-labelledby="connect">
              <h2 id="connect">{t("连接团队")}</h2>
              <p>
                {t(
                  "将示例地址换成你的 CoFlow 团队站点。打开终端显示的网页，输入配对码并核对账号、空间和权限。默认只读。",
                )}
              </p>
              <Command value={"export COFLOW_URL=https://coflow.example.com\ncoflow auth login\ncoflow whoami"} />
              {publicDemo ? (
                <p>{t("公开演示仅供浏览。请在自己的 CoFlow 实例中登录。")}</p>
              ) : (
                <Button asChild variant="outline" size="sm">
                  <Link className="cli-pair-button" href="/credentials?tab=connect#cli-connection">
                    {t("打开 CLI 配对")} <ArrowRight size={14} />
                  </Link>
                </Button>
              )}
            </section>
            <section aria-labelledby="commands">
              <h2 id="commands">{t("常用命令")}</h2>
              <div className="cli-guide-commands">
                <div>
                  <Terminal size={16} />
                  <code>coflow activity list --view starred</code>
                  <span>{t("查看关注对象的动态")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow inbox list --view response</code>
                  <span>{t("查看仍需回应的消息")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow todo list</code>
                  <span>{t("查看任务列表")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow milestone list --status active</code>
                  <span>{t("查看里程碑与进度")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow help milestone</code>
                  <span>{t("查看里程碑命令和权限")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow auth check --scope milestones:read</code>
                  <span>{t("检查当前凭证能否读取里程碑")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow help auth permissions</code>
                  <span>{t("查看如何申请调整权限")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow help report upsert</code>
                  <span>{t("查看上报示例和权限要求")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow ai budget-show --id CONFIG_ID --prepare</code>
                  <span>{t("在网页查看团队模型的月度用量")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow help ai mcp-oauth-start</code>
                  <span>{t("查看 MCP 浏览器授权步骤")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow request status --id REQUEST_ID</code>
                  <span>{t("查询网页审批结果")}</span>
                </div>
                <div>
                  <Terminal size={16} />
                  <code>coflow help --json</code>
                  <span>{t("让 Agent 读取命令、参数和权限")}</span>
                </div>
              </div>
              <p>{t("里程碑命令需要支持 milestones-v1 的服务和0.8.1 或更新版 CLI。读取需单独申请 milestones:read，修改还需 milestones:write。")}</p>
              <p>{t("查看动态和收件箱需要 activity:read 和对应模块的读取权限。管理关注和标为已读还需要 activity:write。")}</p>
              <p>
                {t(
                  "用 --submit 登记请求，或用 --prepare 生成本地草案。将 JSON 粘贴到 Agent 凭证页审查。只有登记的请求能在终端查询结果。",
                )}
              </p>
              <p>
                <a href={`${cliReference}/cli.md`}>
                  {t("查看完整 CLI 使用说明")}
                </a>
                {" · "}
                <a href={`${cliReference}/cli-commands.md`}>
                  {t("CLI 命令表")}
                </a>
                {" · "}
                <ModuleSupportLink />
              </p>
            </section>
          </article>
        </main>
      </div>
    </div>
  );
}
