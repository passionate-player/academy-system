// 默认配置与中性示例数据（可在网页“内容编辑”中自由修改、导出与导入）
window.DEFAULT_ACADEMY_DATA = {
  version: 1,
  settings: {
    academyName: "星辰自律学院",
    academySubtitle: "游戏化课程修读与习惯养成系统",
    graduationCredits: 210,
    examFailPenalties: 1,
    gradFailPenalties: 5,
    skipClassPenalties: 1,
    certificateTitle: "荣誉毕业证书",
    certificateGreeting: "恭喜你已经完成所有专业必修课并修满学分，接下来是最终的毕业考核，请做好准备。",
    certificateOutro: "恭喜毕业！你已经完成了本阶段的全部自律挑战，愿你在未来的学习与生活中持续精进！",
    lockbox: {
      navName: "学习锁盒",
      subtitle: "上传或拍摄图片并设定封存倒计时，倒计时结束前图片将被隐藏；系统自动统计每次封存时长与累计总封存时长。",
      createTitle: "📦 新建图片封存",
      sealedTitleDefault: "学习锁盒已封存",
      sealedHint: "图片已安全封存隐藏，倒计时归零后自动展示",
      sealButtonText: "🔒 立即封存图片",
      unlockedPrefix: "🔓 已解锁展示",
      finishButtonText: "收起并开启新的封存"
    },
    tiers: [
      { id: "intro", name: "入门课程", credits: 5, unlockCredits: 0, color: "#10b981" },
      { id: "normal", name: "普通课程", credits: 10, unlockCredits: 20, color: "#3b82f6" },
      { id: "advanced", name: "高级课程", credits: 15, unlockCredits: 60, color: "#8b5cf6" },
      { id: "master", name: "大师课程", credits: 20, unlockCredits: 150, color: "#f59e0b" }
    ]
  },
  profile: {
    fields: [
      { id: "name", label: "姓名", value: "学员甲" },
      { id: "gender", label: "性别", value: "未填写" },
      { id: "birthDate", label: "出生年月", value: "2005/01/01" },
      { id: "enrollDate", label: "入学时间", value: "2026/09/01" },
      { id: "college", label: "学院", value: "星辰自律学院" },
      { id: "role", label: "身份", value: "正式学员" },
      { id: "mentor", label: "导师 / 督导", value: "林导师" }
    ]
  },
  majors: [
    {
      id: "major-1",
      name: "时间管理学",
      description: "建立规律作息与高效日程规划能力",
      requiredCourseIds: ["c-1", "c-6", "c-13", "c-21", "c-22"]
    },
    {
      id: "major-2",
      name: "体能强化课",
      description: "通过循序渐进的运动计划提升身体素质",
      requiredCourseIds: ["c-3", "c-4", "c-10", "c-14", "c-23"]
    },
    {
      id: "major-3",
      name: "深度专注学",
      description: "克服干扰，培养长时间心流与深度思考能力",
      requiredCourseIds: ["c-8", "c-15", "c-17", "c-24"]
    }
  ],
  courses: [
    // 入门课程 (5学分)
    { id: "c-1", name: "晨间规划入门", tierId: "intro", durationDays: 3, content: "每天早晨列出当日 3 项核心任务", exam: "连续 2 天完成全部核心任务并复盘", scheduleDays: [1, 3, 5], scheduleTime: "08:00 - 08:30", image: "" },
    { id: "c-2", name: "番茄工作法体验", tierId: "intro", durationDays: 3, content: "每天完成 2 个 25 分钟番茄钟", exam: "单日连续完成 4 个番茄钟不看手机", scheduleDays: [2, 4], scheduleTime: "10:00 - 11:00", image: "" },
    { id: "c-3", name: "热身拉伸基础", tierId: "intro", durationDays: 3, content: "每天进行 10 分钟全身静态拉伸", exam: "完整跟练 20 分钟拉伸视频", scheduleDays: [1, 4, 6], scheduleTime: "18:00 - 18:20", image: "" },
    { id: "c-4", name: "基础步数打卡", tierId: "intro", durationDays: 3, content: "每天户外步行 5000 步", exam: "单日完成 8000 步快走", scheduleDays: [2, 5, 7], scheduleTime: "17:30 - 18:15", image: "" },
    { id: "c-5", name: "速读笔记体验", tierId: "intro", durationDays: 3, content: "阅读非虚构书籍 15 分钟并记笔记", exam: "撰写一篇 300 字以上的读书摘要", scheduleDays: [3, 6], scheduleTime: "20:00 - 20:30", image: "" },

    // 普通课程 (10学分)
    { id: "c-6", name: "日程时间块管理", tierId: "normal", durationDays: 5, content: "使用时间块规划全天学习与休息", exam: "连续 3 天时间块执行率达到 85% 以上", scheduleDays: [1, 3], scheduleTime: "09:00 - 10:00", image: "" },
    { id: "c-7", name: "信息断舍离", tierId: "normal", durationDays: 5, content: "每天关闭非必要通知 2 小时", exam: "完成 1 次 6 小时无社交媒体专注日", scheduleDays: [2], scheduleTime: "14:00 - 16:00", image: "" },
    { id: "c-8", name: "抗干扰专注训练", tierId: "normal", durationDays: 5, content: "在安静环境下连续专注学习 45 分钟", exam: "完成一次 90 分钟无中断深度工作", scheduleDays: [4, 6], scheduleTime: "15:00 - 16:00", image: "" },
    { id: "c-9", name: "间歇冲刺学习", tierId: "normal", durationDays: 5, content: "每天进行 2 组高强度知识回顾", exam: "完成一套完整章节的闭卷自测", scheduleDays: [5], scheduleTime: "19:30 - 20:30", image: "" },
    { id: "c-10", name: "有氧耐力训练", tierId: "normal", durationDays: 5, content: "每天慢跑或跳绳 20 分钟", exam: "完成一次 5 公里配速跑或 1500 次跳绳", scheduleDays: [3, 7], scheduleTime: "17:00 - 17:40", image: "" },
    { id: "c-11", name: "费曼输出训练", tierId: "normal", durationDays: 5, content: "用自己的话口述一个新知识点 5 分钟", exam: "录制 10 分钟逻辑清晰的知识讲解", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-12", name: "公开表达练习", tierId: "normal", durationDays: 5, content: "大声朗读文章 10 分钟练习语速", exam: "在社群或朋友面前完成 5 分钟即兴分享", scheduleDays: [], scheduleTime: "", image: "" },

    // 高级课程 (15学分)
    { id: "c-13", name: "长期目标拆解", tierId: "advanced", durationDays: 7, content: "每天追踪季度目标的子里程碑", exam: "制定并执行一份完整的 30 天行动路线图", scheduleDays: [7], scheduleTime: "10:00 - 11:30", image: "" },
    { id: "c-14", name: "核心力量进阶", tierId: "advanced", durationDays: 7, content: "每天完成 3 组核心力量循环训练", exam: "平板支撑累计达到 5 分钟并完成全套力量测试", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-15", name: "深度心流建立", tierId: "advanced", durationDays: 7, content: "每天进行 1 次 90 分钟心流工作块", exam: "单日完成 3 个 90 分钟高质量专注块", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-16", name: "极限抗压挑战", tierId: "advanced", durationDays: 7, content: "在限时条件下完成 2 项复杂任务", exam: "在规定截止时间前独立交付一个完整小项目", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-17", name: "正念冥想训练", tierId: "advanced", durationDays: 7, content: "每天听完一段 15 分钟正念引导音频", exam: "完成 30 分钟静坐呼吸冥想不中断", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-18", name: "长文写作训练", tierId: "advanced", durationDays: 7, content: "每天撰写 500 字结构化思考笔记", exam: "独立完成一篇 2000 字以上的深度长文", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-19", name: "跨界探索实践", tierId: "advanced", durationDays: 7, content: "每天接触一个陌生领域的基础概念", exam: "完成一份跨学科主题的调研报告", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-20", name: "高效复盘体系", tierId: "advanced", durationDays: 7, content: "每晚睡前完成 GRAI 四步复盘", exam: "汇总本周所有复盘并提炼 5 条可执行改进", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-21", name: "自律习惯固化", tierId: "advanced", durationDays: 7, content: "每天按固定仪式启动学习与作息", exam: "签署个人年度自律契约并归档保存", scheduleDays: [], scheduleTime: "", image: "" },

    // 大师课程 (20学分)
    { id: "c-22", name: "时间架构大师", tierId: "master", durationDays: 10, content: "连续 10 天保持早睡早起与零拖延", exam: "完成 24 小时精准日程执行与全周期复盘", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-23", name: "体能全能大师", tierId: "master", durationDays: 10, content: "每天完成有氧+力量双模块训练", exam: "通过综合体能达标测试（耐力+核心+柔韧）", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-24", name: "心流掌控大师", tierId: "master", durationDays: 10, content: "每天产出至少 1 份高价值深度成果", exam: "独立完成一项需要高度专注的综合大作业", scheduleDays: [], scheduleTime: "", image: "" },
    { id: "c-25", name: "逆境韧性大师", tierId: "master", durationDays: 10, content: "主动完成 2 项随机加练任务", exam: "连续完成 5 项随机加练任务并保持稳定心态", scheduleDays: [], scheduleTime: "", image: "" }
  ],
  roulette: [
    { id: "r-1", label: "常规自律日", detail: "今日保持标准作息，不安排额外娱乐时间。", weight: 40, color: "#64748b", penaltyCount: 0 },
    { id: "r-2", label: "加练挑战！", detail: "触发自律警报：今日取消娱乐并额外抽取 1 项加练任务！", weight: 25, color: "#ef4444", penaltyCount: 1 },
    { id: "r-3", label: "专注考验", detail: "需完成 1 次 45 分钟无手机专注，若失败则手动记 1 次处分。", weight: 10, color: "#f97316", penaltyCount: 0 },
    { id: "r-4", label: "运动换奖励", detail: "今日可获得 30 分钟自由娱乐，但需先完成 20 分钟运动。", weight: 10, color: "#eab308", penaltyCount: 0 },
    { id: "r-5", label: "限时奖励", detail: "今日可自由放松 1 小时，结束后需整理书桌 10 分钟。", weight: 10, color: "#3b82f6", penaltyCount: 0 },
    { id: "r-6", label: "超级自由日！", detail: "幸运大奖！今日所有课余时间均可自由支配放松！", weight: 5, color: "#10b981", penaltyCount: 0 }
  ],
  penalties: [
    { id: "p-1", text: "立刻整理书桌与工作区 10 分钟。" },
    { id: "p-2", text: "立刻完成 30 个深蹲或 20 个俯卧撑。" },
    { id: "p-3", text: "立刻背诵 30 个新单词或专业术语。" },
    { id: "p-4", text: "立刻开启手机专注模式 1 小时不刷短视频。" },
    { id: "p-5", text: "立刻完整收听一段 15 分钟复盘/冥想音频。" },
    { id: "p-6", text: "立刻写下 200 字反思日记并保存。" },
    { id: "p-7", text: "立刻拉伸放松并做 2 分钟平板支撑。" },
    { id: "p-8", text: "立刻提前规划明天的时间表并严格核对。" }
  ],
  graduationExam: [
    { id: "g-1", text: "连续 24 小时严格按照既定作息与计划表执行。" },
    { id: "g-2", text: "完成 3 组高强度专注工作块并输出阶段成果。" },
    { id: "g-3", text: "完成一次 30 分钟综合体能训练挑战。" },
    { id: "g-4", text: "整理整个学习周期的所有笔记、复盘与成长记录。" },
    { id: "g-5", text: "撰写个人毕业感言并永久归档保存。" }
  ]
};
