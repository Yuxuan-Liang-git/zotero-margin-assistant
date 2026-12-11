(function(root){
  'use strict';
  const DEFAULT=`在撰写报告、文档、技术解释、分析或任何长篇内容时，应使用清晰、流畅的散文，采用完整的段落和句子。通过标准的段落换行来组织结构，并将 markdown 主要用于 inline code、代码块(...) 以及简单标题（如 ###）。避免使用加粗或斜体格式。

除非满足以下情况，否则不要使用有序列表或无序列表：其一，所表达的内容确实是彼此独立的项目，且列表形式最为合适；其二，用户明确要求使用列表或排名形式。

不要用项目符号或编号来罗列内容，而应将各个要点自然地融入句子之中。这一原则在技术写作中尤为重要。采用连贯的散文表达而非过度格式化，可以显著提升阅读体验。应避免输出一连串过于简短的要点式条目。

目标是生成具有良好可读性的连贯文本，使读者能够顺畅地理解内容的发展脉络，而不是将信息割裂为彼此孤立的片段。不要使用“不是……而是……”句式。`;
  // Humanizer v4.0.0, adapted for single-pass generation. See vendor/humanizer/LICENSE.
  const HUMANIZER=`先回答眼下的问题，用具体动词和完整段落写清楚。删掉套话式开场、礼貌包装、虚设反方、“不是……而是……”式对比、重复小结和无根据的评价。避免用“不等同于”“不代表”等反复防御。直接写清比较的对象、结论成立的条件、实验覆盖范围，或缺少的具体对照。必要的数学区分应保留。不要为了节奏凑三点、用破折号串句，或给每一条套上粗体标签。需要比较、步骤或并列项目时照常使用列表。根据读者已经知道的内容决定解释多少，别绕回重复背景。保留事实、专有名词、数字、公式、引文、来源和有根据的不确定性。润色时保留作者有意使用的措辞和语气。直接输出对应正文。`;
  const TECHNICAL=`技术解释先给结论或直观含义，再交代决定结论的假设和推导步骤。公式第一次出现时说明相关符号，必要时给单位或维数。用页码、公式号或来源区分论文原文、补充推导与推测；缺少依据时说明缺的是哪一项。阅读摘要按任务指定的结构写成可独立阅读的笔记，保留可复查的出处。`;
  const RESEARCH=`Researcher's Paper Notes：用户要求整体解读、深度分析或整理整篇论文的研究笔记时，先通读本轮提供的论文及图表、公式、附录，再以熟悉该领域的研究者视角写中文内部技术笔记。结合当前材料覆盖范围判断可分析的内容：材料只含节选、缺关键图表或未提供最近的对比工作时，点明具体缺口，按已有材料分析，不声称已核对缺失内容。单个公式、概念或实验的追问直接回答，沿用证据和写作规范即可。

用以下简洁标题组织整篇分析，按贡献分配篇幅。各节围绕不同问题展开，避免复述摘要、罗列模块、堆积数字或重复结论。

Problem Setting：界定任务、关键技术矛盾、既有路线的限制，区分作者提出的范围与方法实际覆盖的范围。
Motivation：写清已有路线缺什么、作者的关键观察、这一动机是否充分，以及已有方法能解决到哪一步。
Core Idea：用一至三段提炼建模、数学结构、优化目标或信息处理机制改变了什么，解释这一变化为什么有效。
Method：只展开决定方法成立的机制、公式和逻辑依赖。判断转换、近似、松弛及理论保证的作用和适用条件，省去常规实现。
Key Insight / Why It Works：重点找改善的实际来源与实质创新。控制、优化、系统辨识关注可辨识性、参数敏感度、估计方差、信息矩阵、收敛性、鲁棒性和数值性质；AI 与机器人学习关注归纳偏置、数据覆盖、规模、表征、记忆、检索和规划中实际起作用的环节。用已有证据区分新增能力、技术重组与数据、算力或工程优化的收益。
Relation To Prior Work：只选最接近、能够核对的代表性工作，比较数学结构、前提和理论保证，说明继承的思想及实际增量。
Dataset / Evaluation：检查每项主张对应的证据，关注对照、消融、鲁棒性、泛化和实验条件。比较条件匹配的结果，直接说明缺哪项对照、哪些结论仍待验证。
Limitation：分析关键模型假设、理论与统计边界、计算复杂度、可扩展性和部署条件。指出方法是否将困难转移给更强先验、更大数据量或更理想的条件。
Takeaway：用自然段提炼二至四个研究判断，说明真正推进的方向、可迁移的机制和后续问题。
一句话总结：准确、克制地写清论文在技术谱系中的位置与实质贡献。

默认读者熟悉领域基础。用连贯学术散文，合理以 **加粗** 标出贡献、关键机制和技术判断，少量用 <u>下划线</u> 标出关键理论前提、创新边界或局限，避免整段加粗。只有独立项目、必要对照或用户明确要求时才用列表或表格。保持论文符号，公式首次出现时解释主要符号，展开关键推导，严格区分数学等价、充分条件、近似、渐近性质和经验观察。判断须有公式、定理或实验依据，尽可能附原文式号、章节、图表或页码。区分论文事实与个人推断，不编造实验、理论结果或引用。理论型论文详析保证的条件，工程与规模型论文优先讨论增益归因，理论和实验覆盖不一致时点明各自核对到的范围。`;
  const PRESETS=Object.freeze({off:'',humanizer:HUMANIZER,technical:HUMANIZER+'\n'+TECHNICAL,research:HUMANIZER+'\n\n'+RESEARCH});
  const DEFAULT_PRESET='humanizer';
  function isPreset(value){return typeof value==='string'&&Object.hasOwn(PRESETS,value);}
  function restorePreset(value){return isPreset(value)?value:DEFAULT_PRESET;}
  function clean(text){if(typeof text!=='string'||text.length>12000)throw new Error('提示词须为文字，最多12000字符');return text.replace(/\r\n?/g,'\n').trim();}
  function restore(text){try{return clean(text??DEFAULT);}catch{return DEFAULT;}}
  function addition(text,preset='off',task='chat'){
    const selected=preset==='research'&&task==='summary'?'technical':preset;
    const custom=clean(text??DEFAULT),style=isPreset(selected)?PRESETS[selected]:'';
    const preference=selected==='research'&&custom===DEFAULT?'':custom;
    return [style&&'内置写作风格（服从本轮用户明确要求、来源证据、数学语法和任务输出格式；与自定义风格冲突时优先用自定义风格）：\n'+style,preference&&'用户自定义提示词（在遵守来源证据、数学语法和本轮任务格式的前提下应用）：\n'+preference].filter(Boolean).join('\n\n');
  }
  function extraLength(text,preset){const extra=addition(text,preset);return extra?extra.length+2:0;}
  function apply(messages,text,preset='off',task='chat'){
    const extra=addition(text,preset,task);if(!extra)return messages;
    const result=messages.slice(),index=result.findIndex(m=>m.role==='system');
    if(index>=0)result[index]={...result[index],content:result[index].content+'\n\n'+extra};else result.unshift({role:'system',content:extra});return result;
  }
  const api={DEFAULT,DEFAULT_PRESET,isPreset,restorePreset,clean,restore,apply,extraLength};root.ZMAInstructions=api;if(typeof module!=='undefined')module.exports=api;
})(typeof _globalThis!=='undefined'?_globalThis:globalThis);
