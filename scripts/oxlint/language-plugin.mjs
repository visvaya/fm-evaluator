// Local oxlint plugin: code comments are written in English, and interface texts live in the
// message catalogs. Polish letters are the cheap signal; Polish written without them is not
// caught. The zloty sign "zł" is a currency, not language.

const POLISH_LETTER = /[ąćęłńóśźż]/iu;
const ZLOTY_SIGN = /zł(?!\p{L})/gu;

const isPolish = (text) => POLISH_LETTER.test(text.replaceAll(ZLOTY_SIGN, ''));

const englishOnlyRule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow Polish letters in code comments' },
    messages: { polish: 'Write code comments in English (this comment contains Polish letters).' }
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (isPolish(comment.value)) {
            context.report({ loc: comment.loc, messageId: 'polish' });
          }
        }
      }
    };
  }
};

const DISABLE_DIRECTIVE = /^(?:eslint|oxlint)-disable(?:-line|-next-line)?(?:\s|$)/u;
const REASON = /\s--\s+\S/u;

const hasDisableReason = (text) => {
  return !DISABLE_DIRECTIVE.test(text.trimStart()) || REASON.test(text);
};

const disableReasonRule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Require a reason after a lint disable comment' },
    messages: {
      reason:
        'Add a reason after " -- " to this disable comment, explaining why the rule is not followed.'
    }
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!hasDisableReason(comment.value)) {
            context.report({ loc: comment.loc, messageId: 'reason' });
          }
        }
      }
    };
  }
};

const noPolishTextRule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow Polish letters in string literals, templates and JSX text' },
    messages: {
      polish:
        'Move this text to public/i18n/messages/en.json and pl.json and read it with t() (it contains Polish letters).'
    }
  },
  create(context) {
    const check = (node, text) => {
      if (typeof text === 'string' && isPolish(text)) context.report({ node, messageId: 'polish' });
    };
    return {
      JSXText: (node) => check(node, node.value),
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked)
    };
  }
};

export default {
  meta: { name: 'language' },
  rules: {
    'disable-reason': disableReasonRule,
    'english-comments': englishOnlyRule,
    'no-polish-text': noPolishTextRule
  }
};
