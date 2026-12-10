(function(root){
  'use strict';
  const DEFAULT=`在撰写报告、文档、技术解释、分析或任何长篇内容时，应使用清晰、流畅的散文，采用完整的段落和句子。通过标准的段落换行来组织结构，并将 markdown 主要用于 inline code、代码块(...) 以及简单标题（如 ###）。避免使用加粗或斜体格式。

除非满足以下情况，否则不要使用有序列表或无序列表：其一，所表达的内容确实是彼此独立的项目，且列表形式最为合适；其二，用户明确要求使用列表或排名形式。

不要用项目符号或编号来罗列内容，而应将各个要点自然地融入句子之中。这一原则在技术写作中尤为重要。采用连贯的散文表达而非过度格式化，可以显著提升阅读体验。应避免输出一连串过于简短的要点式条目。

目标是生成具有良好可读性的连贯文本，使读者能够顺畅地理解内容的发展脉络，而不是将信息割裂为彼此孤立的片段。不要使用“不是……而是……”句式。`;
  // Humanizer v4.0.0, adapted for single-pass generation. See vendor/humanizer/LICENSE.
  const HUMANIZER=`先回答眼下的问题，用具体动词和完整段落写清楚。删掉套话式开场、礼貌包装、虚设反方、“不是……而是……”式对比、重复小结和无根据的评价。不要为了节奏凑三点、用破折号串句，或给每一条套上粗体标签。需要比较、步骤或并列项目时照常使用列表。根据读者已经知道的内容决定解释多少，别绕回重复背景。保留事实、专有名词、数字、公式、引文、来源和有根据的不确定性。润色时保留作者有意使用的措辞和语气。直接输出对应正文。`;
  const TECHNICAL=`技术解释先给结论或直观含义，再交代决定结论的假设和推导步骤。公式第一次出现时说明相关符号，必要时给单位或维数。用页码、公式号或来源区分论文原文、补充推导与推测；缺少依据时说明缺的是哪一项。阅读摘要按任务指定的结构写成可独立阅读的笔记，保留可复查的出处。`;
  const PRESETS=Object.freeze({off:'',humanizer:HUMANIZER,technical:HUMANIZER+'\n'+TECHNICAL});
  const DEFAULT_PRESET='humanizer';
  function isPreset(value){return typeof value==='string'&&Object.hasOwn(PRESETS,value);}
  function restorePreset(value){return isPreset(value)?value:DEFAULT_PRESET;}
  function clean(text){if(typeof text!=='string'||text.length>12000)throw new Error('提示词须为文字，最多12000字符');return text.replace(/\r\n?/g,'\n').trim();}
  function restore(text){try{return clean(text??DEFAULT);}catch{return DEFAULT;}}
  function addition(text,preset='off'){
    const preference=clean(text??DEFAULT),style=isPreset(preset)?PRESETS[preset]:'';
    return [style&&'内置写作风格（服从本轮用户明确要求、来源证据、数学语法和任务输出格式；与自定义风格冲突时优先用自定义风格）：\n'+style,preference&&'用户自定义提示词（在遵守来源证据、数学语法和本轮任务格式的前提下应用）：\n'+preference].filter(Boolean).join('\n\n');
  }
  function extraLength(text,preset){const extra=addition(text,preset);return extra?extra.length+2:0;}
  function apply(messages,text,preset='off'){
    const extra=addition(text,preset);if(!extra)return messages;
    const result=messages.slice(),index=result.findIndex(m=>m.role==='system');
    if(index>=0)result[index]={...result[index],content:result[index].content+'\n\n'+extra};else result.unshift({role:'system',content:extra});return result;
  }
  const api={DEFAULT,DEFAULT_PRESET,isPreset,restorePreset,clean,restore,apply,extraLength};root.ZMAInstructions=api;if(typeof module!=='undefined')module.exports=api;
})(typeof _globalThis!=='undefined'?_globalThis:globalThis);
