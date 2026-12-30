"use client";

import { UiBadge } from "@/components/UiBadge";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ImagePlus, RotateCcw, Save } from "lucide-react";
import type { ChangeEvent, FormEvent } from "react";
import { useRef, useState } from "react";
import { validateRewardRange } from "@/lib/rewardShared";
import "../_components/management.css";
import { notifyBrowserIdentityUpdated } from "@/components/BrowserIdentity";
import { SiteComplianceFooter } from "@/components/SiteComplianceFooter";
import type {
  AiProviderAdminStatus,
  AiProviderAdminStatuses,
} from "@/lib/aiProvider";
import { MAX_BROWSER_ICON_BYTES, resolveBrowserTitle } from "@/lib/browserIdentity";
import {
  ICP_RECORD_NUMBER_MAX_CHARS,
  MAX_PUBLIC_SECURITY_RECORD_ICON_BYTES,
  PUBLIC_SECURITY_RECORD_NUMBER_MAX_CHARS,
  validateIcpRecordNumber,
  validatePublicSecurityRecordNumber,
} from "@/lib/siteCompliance";
import {
  AI_CUSTOM_PROMPT_MAX_CHARS,
  AI_COOLDOWN_MAX_SECONDS,
  AI_COOLDOWN_MIN_SECONDS,
  isValidAiCooldownSeconds,
  type SystemSettings,
} from "@/lib/settings";
import {
  AiProviderProfileEditor,
  CooldownRow,
  Textarea,
  TextInput,
  aiProfileSettingKeys,
  aiPromptDefinitions,
} from "./settings-form-sections";

const sections = [
  ["reward","抽奖"],
  ["general","基础"],
  ["identity","浏览器"],
  ["records","备案"],
  ["limits","评测"],
  ["ai","AI 助手"],
  ["registration","注册"]
] as const;

export function SettingsForm({
  initialAiProviderStatuses,
  initialRevision,
  initialSettings,
}: {
  initialAiProviderStatuses: AiProviderAdminStatuses;
  initialRevision: string;
  initialSettings: SystemSettings;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState(initialSettings);
  const [aiProviderStatuses, setAiProviderStatuses] = useState(
    initialAiProviderStatuses,
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(initialRevision);
  const [saved, setSaved] = useState(initialSettings);
  const [conflict, setConflict] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dirty = (Object.keys(saved) as (keyof SystemSettings)[]).some(key => settings[key] !== saved[key]);

  function clearInvalidField() {
    const target = form.current?.querySelector('[aria-errormessage="settings-error"]');
    target?.removeAttribute("aria-invalid");
    target?.removeAttribute("aria-errormessage");
  }

  function rejectInput(key: keyof SystemSettings, reason: string) {
    setError(reason);
    const input = form.current?.elements.namedItem(key);
    if (!(input instanceof HTMLElement)) return;
    const details = input.closest("details");
    if (details) details.open = true;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-errormessage", "settings-error");
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: "center", inline: "nearest" });
  }

  function update(key: keyof SystemSettings, value: string) {
    setSettings((current) => ({ ...current, [key]: value }));
    setMessage("");
    if (!conflict) setError("");
    clearInvalidField();
  }

  function uploadBrowserIcon(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage("");
    setError("");

    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension !== "png" && extension !== "ico") {
      setError("浏览器标签图标仅支持 PNG 或 ICO 文件");
      return;
    }
    if (file.size > MAX_BROWSER_ICON_BYTES) {
      setError("浏览器标签图标不能超过 256KB");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => setError("图标读取失败，请重新选择");
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      if (commaIndex === -1) {
        setError("图标读取失败，请重新选择");
        return;
      }
      const mime = extension === "ico" ? "image/x-icon" : "image/png";
      update("browserIcon", `data:${mime};base64,${result.slice(commaIndex + 1)}`);
    };
    reader.readAsDataURL(file);
  }

  function uploadPublicSecurityRecordIcon(
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage("");
    setError("");

    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension !== "png") {
      setError("公安备案图标仅支持 PNG 文件");
      return;
    }
    if (file.size > MAX_PUBLIC_SECURITY_RECORD_ICON_BYTES) {
      setError("公安备案图标不能超过 64KB");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => setError("公安备案图标读取失败，请重新选择");
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      if (commaIndex === -1) {
        setError("公安备案图标读取失败，请重新选择");
        return;
      }
      update(
        "publicSecurityRecordIcon",
        `data:image/png;base64,${result.slice(commaIndex + 1)}`,
      );
    };
    reader.readAsDataURL(file);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || conflict) return;
    clearInvalidField();
    setMessage("");
    setError("");

    const rewardError = validateRewardRange(settings.rewardMinPoints, settings.rewardMaxPoints);
    if (rewardError) {
      const minimumInvalid = validateRewardRange(settings.rewardMinPoints, settings.rewardMinPoints);
      rejectInput(minimumInvalid ? "rewardMinPoints" : "rewardMaxPoints", rewardError);
      return;
    }

    if (!settings.siteName.trim()) {
      rejectInput("siteName", "平台名称不能为空");
      return;
    }
    const icpRecordError = validateIcpRecordNumber(settings.icpRecordNumber);
    if (icpRecordError) {
      rejectInput("icpRecordNumber", icpRecordError);
      return;
    }
    const publicSecurityRecordError = validatePublicSecurityRecordNumber(
      settings.publicSecurityRecordNumber,
    );
    if (publicSecurityRecordError) {
      rejectInput("publicSecurityRecordNumber", publicSecurityRecordError);
      return;
    }
    if (
      Boolean(settings.publicSecurityRecordNumber.trim()) !==
      Boolean(settings.publicSecurityRecordIcon)
    ) {
      rejectInput("publicSecurityRecordNumber", "公安备案号与公安备案图标必须同时填写或同时留空");
      return;
    }
    if (!Number.isInteger(Number(settings.defaultTimeLimitMs)) || Number(settings.defaultTimeLimitMs) <= 0) {
      rejectInput("defaultTimeLimitMs", "默认评测时间限制必须是正整数");
      return;
    }
    if (!Number.isInteger(Number(settings.defaultMemoryLimitMb)) || Number(settings.defaultMemoryLimitMb) <= 0) {
      rejectInput("defaultMemoryLimitMb", "默认评测内存限制必须是正整数");
      return;
    }
    for (const profile of ["programming", "objective"] as const) {
      const keys = aiProfileSettingKeys[profile];
      const label = profile === "programming" ? "编程题" : "选择判断题";
      if (
        settings[keys.provider] === "custom" &&
        !settings[keys.baseUrl].trim()
      ) {
        rejectInput(keys.baseUrl, `${label}自定义 AI 服务必须填写 Base URL`);
        return;
      }
      if (!settings[keys.model].trim()) {
        rejectInput(keys.model, label + " AI 模型 ID 不能为空");
        return;
      }
      for (const definition of aiPromptDefinitions[profile]) {
        const value = settings[definition.key];
        if (!value.trim()) {
          rejectInput(definition.key, `${definition.label}提示词不能为空`);
          return;
        }
        if (value.length > AI_CUSTOM_PROMPT_MAX_CHARS) {
          rejectInput(definition.key,
            `${definition.label}提示词不能超过 ${AI_CUSTOM_PROMPT_MAX_CHARS} 个字`,
          );
          return;
        }
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
          rejectInput(definition.key, `${definition.label}提示词不能包含非法控制字符`);
          return;
        }
      }
    }
    for (const [label, key] of [
      ["学生编程助手", "aiProgrammingStudentCooldownSeconds"],
      ["学生选择判断解析", "aiObjectiveStudentCooldownSeconds"],
      ["老师学情摘要", "aiProgrammingTeacherCooldownSeconds"],
      ["老师选择判断解析", "aiObjectiveTeacherCooldownSeconds"],
      ["管理员学情摘要", "aiProgrammingAdminCooldownSeconds"],
      ["管理员选择判断解析", "aiObjectiveAdminCooldownSeconds"],
    ] as const) {
      if (!isValidAiCooldownSeconds(settings[key])) {
        rejectInput(key,
          `${label}触发间隔必须是 ${AI_COOLDOWN_MIN_SECONDS}–${AI_COOLDOWN_MAX_SECONDS} 秒的整数`,
        );
        return;
      }
    }

    setPending(true);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision, settings }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409) setConflict(true);

      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "保存设置失败，已保留输入。");
        return;
      }

      if (!data?.revision || typeof data.revision !== "string" ||
          Object.keys(settings).some(key => typeof data.settings?.[key] !== "string")) throw new Error();
      const savedSettings = data.settings as SystemSettings;
      setSaved(savedSettings);
      setSettings(savedSettings);
      setRevision(data.revision);
      if (data.aiProviderStatuses) {
        setAiProviderStatuses(
          data.aiProviderStatuses as AiProviderAdminStatuses,
        );
      } else if (data.aiProviderStatus) {
        setAiProviderStatuses((current) => ({
          ...current,
          programming: data.aiProviderStatus as AiProviderAdminStatus,
        }));
      }
      notifyBrowserIdentityUpdated(savedSettings);
      router.refresh();
      setMessage("系统设置已保存并生效");
    } catch {
      setError("暂时无法确认保存结果，已保留输入。请先核对服务器上的设置。");
    } finally {
      setPending(false);
    }
  }

  return (
    <form ref={form} className="manage-settings grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4" onSubmit={submit} noValidate>
      <nav aria-label="设置分组" className="flex flex-wrap items-center gap-2">
        {sections.map(([id, label]) => (
          <a key={id} className="btn btn-secondary" href={"#settings-" + id}>{label}</a>
        ))}
      </nav>
      <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5" disabled={pending}>
      <section id="settings-reward" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">首次通过抽奖</h2>
        <p className="mt-2 text-sm text-steel">日常与专项首次通过可抽奖；修改仅影响新机会，已获得的奖励与挑战继续有效。</p>
        <label className="my-4 flex items-center gap-2 font-bold">
          <input type="checkbox" checked={settings.rewardsEnabled === "true"} onChange={(event) => update("rewardsEnabled", String(event.target.checked))} />
          开启抽奖奖励
        </label>
        <div className="grid gap-4 md:grid-cols-2">
          <TextInput label="最低奖励积分" name="rewardMinPoints" value={settings.rewardMinPoints} onChange={(value) => update("rewardMinPoints", value)} />
          <TextInput label="最高奖励积分" name="rewardMaxPoints" value={settings.rewardMaxPoints} onChange={(value) => update("rewardMaxPoints", value)} />
        </div>
        <p className="mt-3 text-sm text-steel">范围包含上下限，须为正整数。接受同类型同分类的随机挑战，24 小时内通过可再获得一次原奖励。</p>
      </section>
      <section id="settings-general" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">基础设置</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <TextInput
            label="平台名称"
            name="siteName" value={settings.siteName}
            onChange={(value) => update("siteName", value)}
          />
          <TextInput
            label="平台副标题"
            value={settings.siteSubtitle}
            onChange={(value) => update("siteSubtitle", value)}
          />
          <Textarea
            label="学生端公告"
            value={settings.studentNotice}
            onChange={(value) => update("studentNotice", value)}
          />
          <Textarea
            label="管理员端公告"
            value={settings.adminNotice}
            onChange={(value) => update("adminNotice", value)}
          />
        </div>
      </section>

      <section id="settings-identity" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">浏览器标签设置</h2>
        <p className="mt-2 text-sm font-semibold text-ink-600">
          控制浏览器标签页显示的名称和小图标。名称留空时自动使用平台名称。
        </p>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <TextInput
            label="浏览器标签名称"
            maxLength={60}
            placeholder={`留空则显示：${settings.siteName}`}
            value={settings.browserTitle}
            onChange={(value) => update("browserTitle", value)}
          />
          <div className="border border-ink-950/10 bg-paper-50 p-4">
            <p className="text-xs font-black uppercase tracking-[0.12em] text-ink-500">当前预览</p>
            <div className="mt-2 flex items-center gap-3">
              {settings.browserIcon ? (
                <Image
                  alt="浏览器标签图标预览"
                  className="h-10 w-10 object-contain"
                  height={40}
                  src={settings.browserIcon}
                  unoptimized
                  width={40}
                />
              ) : (
                <span className="grid h-10 w-10 place-items-center border border-dashed border-ink-950/20 text-xs font-black text-ink-400">默认</span>
              )}
              <span className="max-w-64 truncate font-black text-ink-950">
                {resolveBrowserTitle(settings)}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="btn btn-secondary cursor-pointer">
            <ImagePlus size={16} />上传 PNG / ICO
            <input
              accept=".png,.ico,image/png,image/x-icon,image/vnd.microsoft.icon"
              className="sr-only"
              onChange={uploadBrowserIcon}
              type="file"
            />
          </label>
          <button
            className="btn btn-secondary"
            disabled={!settings.browserIcon}
            onClick={() => update("browserIcon", "")}
            type="button"
          >
            <RotateCcw size={16} />恢复默认图标
          </button>
          <p className="text-xs font-semibold text-ink-500">建议使用正方形 64×64 或 128×128 图片，最大 256KB。</p>
        </div>
      </section>

      <section id="settings-records" className="surface scroll-mt-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">备案信息</h2>
            <p className="mt-2 max-w-3xl text-sm font-semibold leading-6 text-ink-600">
              保存后显示在全站页脚。公安备案尚未通过时保持对应两项为空；审核通过后填入备案号并上传平台提供的官方图标即可生效。
            </p>
          </div>
          <UiBadge className="border border-steel/20 bg-steel/10 px-3 py-1.5 text-xs font-black text-steel">
            固定官方查询链接
          </UiBadge>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <TextInput
            label="ICP备案号"
            maxLength={ICP_RECORD_NUMBER_MAX_CHARS}
            onChange={(value) => update("icpRecordNumber", value)}
            placeholder="例如：陕ICP备2026021441号-1"
            name="icpRecordNumber" value={settings.icpRecordNumber}
          />
          <TextInput
            label="公安备案号"
            maxLength={PUBLIC_SECURITY_RECORD_NUMBER_MAX_CHARS}
            onChange={(value) => update("publicSecurityRecordNumber", value)}
            placeholder="审核通过后填写，例如：陕公网安备61011302000000号"
            name="publicSecurityRecordNumber" value={settings.publicSecurityRecordNumber}
          />
        </div>

        <div className="mt-5 border-t border-ink-950/10 pt-5">
          <p className="text-sm font-bold text-ink-800">公安备案官方图标</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="btn btn-secondary cursor-pointer">
              <ImagePlus size={16} />上传 PNG
              <input
                accept=".png,image/png"
                className="sr-only"
                onChange={uploadPublicSecurityRecordIcon}
                type="file"
              />
            </label>
            <button
              className="btn btn-secondary"
              disabled={!settings.publicSecurityRecordIcon}
              onClick={() => update("publicSecurityRecordIcon", "")}
              type="button"
            >
              <RotateCcw size={16} />清除图标
            </button>
            {settings.publicSecurityRecordIcon ? (
              <UiBadge className="inline-flex items-center gap-2 border border-ink-950/10 bg-paper-50 px-3 py-2 text-xs font-bold text-ink-600">
                <Image
                  alt="公安备案图标预览"
                  className="h-5 w-5 object-contain"
                  height={20}
                  src={settings.publicSecurityRecordIcon}
                  unoptimized
                  width={20}
                />
                已选择官方图标
              </UiBadge>
            ) : null}
          </div>
          <p className="mt-2 text-xs font-semibold text-ink-500">
            仅支持全国互联网安全管理服务平台提供的 PNG，最大 64KB；公安备案号与图标须同时填写。
          </p>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-ink-500">
            全站页脚预览
          </p>
          <SiteComplianceFooter preview settings={settings} />
        </div>
      </section>

      <section id="settings-limits" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">评测默认设置</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <TextInput
            label="默认时间限制（ms）"
            min={1}
            type="number"
            name="defaultTimeLimitMs" value={settings.defaultTimeLimitMs}
            onChange={(value) => update("defaultTimeLimitMs", value)}
          />
          <TextInput
            label="默认内存限制（MB）"
            min={1}
            type="number"
            name="defaultMemoryLimitMb" value={settings.defaultMemoryLimitMb}
            onChange={(value) => update("defaultMemoryLimitMb", value)}
          />
        </div>
        <div className="mt-4">
          <Textarea
            label="默认 C++ 代码模板"
            minHeight="min-h-72"
            value={settings.defaultCppTemplate}
            onChange={(value) => update("defaultCppTemplate", value)}
          />
        </div>
      </section>

      <section id="settings-ai" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">AI 助手设置</h2>
        <p className="mt-2 text-sm font-semibold text-ink-600">
          编程题与选择判断题可以使用不同服务商、模型和思考模式。API Key
          仍只从服务器环境变量读取，不会写入数据库或发送到浏览器。
        </p>

        <div className="mt-5 grid gap-5 2xl:grid-cols-2">
          <AiProviderProfileEditor
            label="编程题 AI 模型"
            description="用于学生编程助手、后台编程校题助手，以及老师和管理员的学情 AI 摘要。"
            onError={setError}
            pending={pending}
            profile="programming"
            settings={settings}
            status={aiProviderStatuses.programming}
            update={update}
          />
          <AiProviderProfileEditor
            label="选择判断 AI 模型"
            description="用于管理员和老师校题时生成选择题、判断题解析。"
            onError={setError}
            pending={pending}
            profile="objective"
            settings={settings}
            status={aiProviderStatuses.objective}
            update={update}
          />
        </div>

        <div className="mt-6 border-t border-ink-950/10 pt-5">
          <h3 className="text-lg font-black">角色 AI 触发间隔</h3>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            只在真正调用上游模型时开始计时；有效缓存和幂等重放不会消耗间隔。
          </p>
          <div className="mt-4 overflow-x-auto border border-ink-950/10">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead className="bg-paper-100 text-left text-xs font-black uppercase tracking-[0.08em] text-ink-600">
                <tr>
                  <th className="border-b border-ink-950/10 px-4 py-3">角色</th>
                  <th className="border-b border-ink-950/10 px-4 py-3">
                    编程题 AI
                  </th>
                  <th className="border-b border-ink-950/10 px-4 py-3">
                    选择判断 AI
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-950/10 bg-white/45">
                <CooldownRow
                  objectiveKey="aiObjectiveStudentCooldownSeconds"
                  programmingKey="aiProgrammingStudentCooldownSeconds"
                  roleLabel="学生"
                  settings={settings}
                  update={update}
                />
                <CooldownRow
                  objectiveKey="aiObjectiveTeacherCooldownSeconds"
                  programmingKey="aiProgrammingTeacherCooldownSeconds"
                  roleLabel="老师"
                  settings={settings}
                  update={update}
                />
                <CooldownRow
                  objectiveKey="aiObjectiveAdminCooldownSeconds"
                  programmingKey="aiProgrammingAdminCooldownSeconds"
                  roleLabel="管理员"
                  settings={settings}
                  update={update}
                />
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs font-semibold text-ink-500">
            客观题间隔同时用于首次生成和主动刷新；有效共享缓存的普通读取不计时。
          </p>
        </div>

        <div className="mt-6 border-t border-ink-950/10 pt-5">
          <label className="inline-flex items-center gap-3 text-sm font-bold text-ink-800">
            <input
              checked={settings.aiPracticeEnabled === "true"}
              type="checkbox"
              onChange={(event) =>
                update("aiPracticeEnabled", event.target.checked ? "true" : "false")
              }
            />
            日常练习开启 AI 思路
          </label>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            关闭后，学生日常刷题页不会显示 AI 按钮；服务端接口也会拒绝请求。
          </p>
          <label className="mt-5 inline-flex items-center gap-3 text-sm font-bold text-ink-800">
            <input
              checked={settings.aiObjectiveExplanationEnabled === "true"}
              type="checkbox"
              onChange={(event) =>
                update(
                  "aiObjectiveExplanationEnabled",
                  event.target.checked ? "true" : "false",
                )
              }
            />
            选择判断题开启 AI 解析
          </label>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            解析结果由管理员、老师和获授权学生共享；任一角色重新生成成功后都会更新共享版本。
          </p>
          <label className="mt-5 inline-flex items-center gap-3 text-sm font-bold text-ink-800">
            <input
              checked={settings.aiStudentObjectiveExplanationEnabled === "true"}
              type="checkbox"
              onChange={(event) =>
                update(
                  "aiStudentObjectiveExplanationEnabled",
                  event.target.checked ? "true" : "false",
                )
              }
            />
            学生端开启选择判断 AI 解析
          </label>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            还需学生个人权限开启且当前题已完成至少一次日常提交；正式考试中始终不可用。
          </p>
          <label className="mt-5 inline-flex items-center gap-3 text-sm font-bold text-ink-800">
            <input
              checked={settings.aiStaffProgrammingAssistEnabled === "true"}
              type="checkbox"
              onChange={(event) =>
                update(
                  "aiStaffProgrammingAssistEnabled",
                  event.target.checked ? "true" : "false",
                )
              }
            />
            后台开启编程题 AI 助手
          </label>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            供管理员和老师校题使用，不受学生日常或考试 AI 开关影响。
          </p>
          <label className="mt-5 grid max-w-md gap-2 text-sm font-bold text-ink-800">
            AI 对话记录保留时间
            <select
              className="field"
              onChange={(event) => update("aiConversationRetentionDays", event.target.value)}
              value={settings.aiConversationRetentionDays}
            >
              <option value="30">30 天</option>
              <option value="90">90 天</option>
              <option value="180">180 天（推荐）</option>
              <option value="365">365 天</option>
              <option value="0">永久保留</option>
            </select>
          </label>
          <p className="mt-2 text-sm font-semibold text-ink-600">
            只保存学生可见的问答和调用统计，不保存学生代码、完整 Prompt 或模型推理内容。
          </p>
        </div>
      </section>

      <section id="settings-registration" className="surface scroll-mt-6 p-5">
        <h2 className="text-xl font-black">注册设置</h2>
        <label className="mt-5 inline-flex items-center gap-3 text-sm font-bold text-ink-800">
          <input
            checked={settings.allowStudentRegister === "true"}
            type="checkbox"
            onChange={(event) =>
              update("allowStudentRegister", event.target.checked ? "true" : "false")
            }
          />
          允许学生自助注册
        </label>
        <p className="mt-2 text-sm font-semibold text-ink-600">
          当前 Demo 暂未开放注册页，此开关先作为后续注册功能预留。
        </p>
      </section>

      </fieldset>
      <footer className="surface manage-save-bar flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {error && <p id="settings-error" role="alert" className="font-semibold text-rose-700">{error}</p>}
          {conflict && <p>已保留本页输入。请在
            <a href="/admin/settings" target="_blank" rel="noopener noreferrer" className="font-bold text-steel underline">新标签页核对最新设置</a>
            ，在最新版本上重新修改。
          </p>}
          {!error && !conflict && (
            <p role="status" className={message ? "font-bold text-emerald-700" : "text-ink-700"}>
              {message || (pending ? "正在保存所有分组" : dirty ? "有未保存的修改" : "保存时将更新全部分组")}
            </p>
          )}
        </div>
        <button className="btn btn-primary justify-center" aria-busy={pending} disabled={pending || conflict} type="submit">
          <Save size={16} />
          {pending ? "保存中..." : "保存设置"}
        </button>
      </footer>
    </form>
  );
}
