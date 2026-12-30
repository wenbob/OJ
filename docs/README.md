# 文档导航

| 需要做什么 | 当前权威说明 |
| --- | --- |
| 安装、了解架构、模型及 API | [项目 README](../README.md) |
| 了解三端 AI 按钮、草稿变化、权限和模型调用 | [AI 辅导](../README.md#ai-辅导) · [服务端配置与验收](deploy.md#ai-配置与验收) |
| 对比版本、检查升级步骤与发布前验证结果 | [版本说明](../CHANGELOG.md) |
| 按阶段检索错题、安排复习和定向考试 | [学情看板与定向复习](learning-archive-2026-12-13.md) |
| 学生做题、考试、我的奖励与公告 | [学生使用说明](student-guide.md) |
| 老师组卷、学情、作业与反馈 | [老师端使用说明](teacher-guide.md) |
| 管理题库、账号、奖励设置、公告与反馈 | [管理员手册](admin-guide.md) |
| 了解反馈权限、接口、截图和迁移 | [问题反馈功能说明](feedback.md) |
| 验收三端导航、做题区、按钮和动效 | [已发布实现](ui-upgrade-proposal/implementation.md) · [72 个页面](ui-upgrade-proposal/route-checklist.md) |
| 维护共用组件和题目入口 | [组件约定与历史截图](ui-unification-2026-10-02.md) |
| 维护样例差异标红与精简编程提交结果 | [编程反馈说明与验证](programming-feedback-2026-10-07.md) |
| 维护账号草稿隔离与学生题库搜索筛选 | [草稿与题库说明](drafts-and-library-2026-10-11.md) |
| 维护老师与管理员题库搜索、筛选和题序保护 | [后台题库筛选说明](staff-library-2026-10-11.md) |
| 维护考试归档、删除保护与个人历史考试 | [考试归档说明](exam-archiving-2026-10-11.md) |
| 核对旧考试关联的备份证据及恢复范围 | [历史考试关联核查](exam-history-audit-2026-10-11.md) |
| 维护学生首页、天梯布局与八档徽章 | [首页与天梯视觉说明](student-arena-ui-2026-10-02.md) |
| 管理天梯积分、段位门槛与私有调分记录 | [天梯积分管理说明](ladder-management-2026-10-02.md) |
| 部署、备份、回滚、证书及排障 | [部署手册](deploy.md) |
| 修改代码和回归验证 | [协作规则](../AGENTS.md) · [业务规则与回归检查](business-rules.md) |

## 设计与历史记录

早期设计和截图反映各自版本。现行页面、权限和部署步骤以表中的指南和对应源码为准。

- 做题流程可按[学生体验一期](student-experience-phase1.md)、[学生体验二期](student-experience-phase2.md)和[后台教学流程](staff-experience-phase3.md)查阅。
- 设计资料包括[架构图](architecture/index.html)、[界面素材](ui-assets.md)和[界面实现](ui-implementation.md)。
- 历史验收按主题查阅[题库筛选](ops-review-2026-10-12-staff-library.md)、[考试归档](ops-review-2026-10-11-exam-archive.md)、[草稿隔离](ops-review-2026-10-11-drafts-library.md)、[编程反馈](ops-review-2026-10-07-programming-feedback.md)、[天梯积分](ops-review-2026-10-02-ladder.md)、[三端界面](ops-review-2026-10-02-ui-unification.md)、[首页导航](ops-review-2026-10-01-ui.md)、[奖励与公告](ops-review-2026-09-27-rewards-announcements.md)和[问题反馈](ops-review-2026-09-17-feedback.md)。

`ops-review-*.md` 保存对应日期的发布和事故证据，部分记录仅在本地留存。历史路径、备份和命令需重新核验。版本差异见[版本说明](../CHANGELOG.md)，操作前请查阅[部署手册](deploy.md)。
