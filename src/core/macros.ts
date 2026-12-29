/**
 * 会改东西或每次结果不同的宏：{{setvar}}、{{incvar}}、{{random}}…
 * 酒馆发请求时已经执行过一次；工具箱为了「信息流」再替换一遍，就会执行第二次（变量被改两次、写进聊天文件）。
 * 带这些宏的文字不替换，原样用。
 */
export const SIDE_EFFECT_MACRO = /\{\{(?!\s*\/\/)[\s#!?~>/]*(?:(?:set|inc|dec|add|delete|flush)(?:global)?var(?:key|index)?\b|(?:random|roll|pick)\b|[.$]\s*[\w-]+\s*(?:\+\+|--(?![\w-])|[+-]=|=(?!=)|\|\|=|\?\?=))/i;

/** {{// 注释}} 不算。要读角色卡、人设内容的宏，包括别名，照酒馆的 env-macros.js 和 instruct-macros.js 列全。{{char}}、{{charIfNotGroup}} 只是名字，不算 */
export const CARD_MACRO = /\{\{(?!\s*\/\/)[\s#!?~>/]*(?:if[\s:!]+)?(?:char(?:Prompt|Instruction|Jailbreak|Description|Personality|Scenario|DepthPrompt|CreatorNotes|FirstMessage|_?Version)|description|personality|scenario|persona|mesExamples(?:Raw)?|creatorNotes|greeting|version|systemPrompt)\b/i;

/** 酒馆的「场景格式」「性格格式」：没有内容就什么都不发，格式留空就发原文 */
export const withFormat = (format: unknown, name: string, text: string): string =>
  (text && typeof format === 'string' && format ? format.replace(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, 'gi'), () => text) : text);
