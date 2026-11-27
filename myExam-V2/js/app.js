(function () {
  'use strict';

  var DATA_DIR = 'data/';
  var LOCAL_KEY = 'myExam.answerDetails';
  var DEFAULT_TYPE_SCORE = { '1': 2, '2': 3, '3': 1 };
  var TYPE_META = {
    '1': { name: '单选题', short: '单选' },
    '2': { name: '多选题', short: '多选' },
    '3': { name: '判断题', short: '判断' }
  };

  var state = {
    bank: [],
    startExam: null,
    fileResults: [],
    results: [],
    typeScore: {},
    mode: 'home',
    examId: '',
    examName: '',
    questions: [],
    groups: [],
    byId: {},
    ordered: [],
    currentIndex: 0,
    answers: {},
    startTime: null,
    result: null,
    resultSubjectMap: {}
  };

  var els = {
    app: document.getElementById('app'),
    homeLink: document.getElementById('homeLink'),
    modeBadge: document.getElementById('modeBadge'),
    examMeta: document.getElementById('examMeta'),
    answerToggleWrap: document.getElementById('answerToggleWrap'),
    showAnswer: document.getElementById('showAnswer'),
    summary: null,
    nav: null,
    content: null
  };

  function fetchJson(path) {
    return fetch(path, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) {
        throw new Error('加载失败：' + path + '（' + res.status + '）');
      }
      return res.json();
    });
  }

  function getUrlParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function getExamFileName(examId) {
    return DATA_DIR + 'examId=' + encodeURIComponent(examId) + '.json';
  }

  function normalizeIdList(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map(function (item) {
      if (item && typeof item === 'object') {
        return String(item.subjectId || item.id || '');
      }
      return String(item || '');
    }).filter(Boolean);
  }

  function normalizeRecords(data) {
    if (Array.isArray(data)) {
      return data.filter(function (item) {
        return item && typeof item === 'object';
      });
    }
    if (data && typeof data === 'object') {
      if (Array.isArray(data.records)) {
        return data.records;
      }
      if (data.examResultId || Array.isArray(data.subjectList)) {
        return [data];
      }
    }
    return [];
  }

  function groupQuestions(questions, subjectIdList) {
    var byId = {};
    questions.forEach(function (q) {
      byId[String(q.subjectId)] = q;
    });

    var ordered = [];
    var used = {};
    subjectIdList.forEach(function (id) {
      var key = String(id);
      if (byId[key] && !used[key]) {
        ordered.push(byId[key]);
        used[key] = true;
      }
    });

    if (subjectIdList.length === 0) {
      ordered = questions.slice();
    }

    var groups = [];
    var groupMap = {};
    ordered.forEach(function (q) {
      var type = String(q.subjectType || '1');
      if (!groupMap[type]) {
        groupMap[type] = {
          type: type,
          name: (TYPE_META[type] || { name: '其他题' }).name,
          questions: []
        };
        groups.push(groupMap[type]);
      }
      groupMap[type].questions.push(q);
    });

    return { ordered: ordered, groups: groups, byId: byId };
  }

  function getOptionKey(option, index) {
    var optionId = String(option.optionId || '');
    if (optionId === '对' || optionId === '错') {
      return optionId;
    }
    var title = String(option.optionTitle || '');
    var match = title.match(/^\s*([A-Za-z])[.、．:：]/);
    return match ? match[1].toUpperCase() : String.fromCharCode(65 + index);
  }

  function getOptionText(option) {
    var text = String(option.optionTitle || '');
    return text.replace(/^\s*[A-Za-z][.、．:：]\s*/, '');
  }

  function getOptions(question) {
    if (String(question.subjectType) === '3') {
      return [
        { optionId: '对', optionTitle: '对' },
        { optionId: '错', optionTitle: '错' }
      ];
    }
    return Array.isArray(question.optionList) ? question.optionList : [];
  }

  function getCorrectIds(question) {
    if (String(question.subjectType) === '3') {
      return [String(question.answer || '').trim()];
    }
    return String(question.answer || '').split('&').map(function (id) {
      return id.trim();
    }).filter(Boolean);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function appendRichText(parent, text) {
    var source = String(text || '');
    var pattern = /```[^\n]*\r?\n([\s\S]*?)```/g;
    var lastIndex = 0;
    var match;

    while ((match = pattern.exec(source)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(source.slice(lastIndex, match.index)));
      }
      var codeText = match[1].replace(/\r?\n$/, '');
      var pre = el('pre', 'code-block');
      pre.appendChild(el('code', '', codeText));
      parent.appendChild(pre);
      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < source.length) {
      parent.appendChild(document.createTextNode(source.slice(lastIndex)));
    }
  }

  function isDoubtful(question) {
    return String(question.mark || '').trim().indexOf('2check') === 0;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDateTime(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
  }

  function round2(n) {
    return Math.round(Number(n || 0) * 100) / 100;
  }

  function buildTypeScore(provided) {
    var map = {};
    Object.keys(DEFAULT_TYPE_SCORE).forEach(function (key) {
      map[key] = DEFAULT_TYPE_SCORE[key];
    });
    if (Array.isArray(provided)) {
      provided.forEach(function (item) {
        if (!item) {
          return;
        }
        var type = String(item.subjectType || '');
        var score = Number(item.subjectScore);
        if (type && !isNaN(score)) {
          map[type] = score;
        }
      });
    }
    return map;
  }

  function getTypeScore(question) {
    var type = String(question.subjectType || '1');
    if (state.typeScore[type] !== undefined) {
      return Number(state.typeScore[type]);
    }
    return DEFAULT_TYPE_SCORE[type] || 0;
  }

  function getAnswerIds(question) {
    return state.answers[String(question.subjectId)] || [];
  }

  function isAnswered(question) {
    return getAnswerIds(question).length > 0;
  }

  function isAnswerCorrect(question, ids) {
    var correct = getCorrectIds(question).slice().sort();
    var user = (ids || []).map(String).slice().sort();
    if (correct.length !== user.length) {
      return false;
    }
    for (var i = 0; i < correct.length; i += 1) {
      if (correct[i] !== user[i]) {
        return false;
      }
    }
    return true;
  }

  function getResultUserIds(question) {
    var entry = state.resultSubjectMap[String(question.subjectId)];
    if (!entry) {
      return [];
    }
    return String(entry.answer || '').split('&').map(function (id) {
      return id.trim();
    }).filter(Boolean);
  }

  function readLocalResults() {
    try {
      var raw = window.localStorage.getItem(LOCAL_KEY);
      return raw ? normalizeRecords(JSON.parse(raw)) : [];
    } catch (error) {
      return [];
    }
  }

  function writeLocalResults(records) {
    try {
      window.localStorage.setItem(LOCAL_KEY, JSON.stringify(records));
    } catch (error) {
      // localStorage 不可用时忽略，服务端仍会保存。
    }
  }

  function mergeResults(fileResults, localResults) {
    var map = {};
    var merged = [];
    fileResults.concat(localResults).forEach(function (item) {
      if (!item) {
        return;
      }
      var key = String(item.examResultId || '');
      if (!key) {
        key = String(item.examId || '') + '|' + String(item.endAnswerTime || '');
      }
      if (!map[key]) {
        map[key] = true;
        merged.push(item);
      }
    });
    return merged.sort(function (a, b) {
      return String(b.endAnswerTime || '').localeCompare(String(a.endAnswerTime || ''));
    });
  }

  function upsertResult(records, record) {
    var key = String(record.examResultId);
    var next = records.filter(function (item) {
      return String(item.examResultId) !== key;
    });
    next.unshift(record);
    return next;
  }

  function persistResult(record) {
    var local = upsertResult(readLocalResults(), record);
    writeLocalResults(local);
    state.results = mergeResults(state.fileResults, local);

    return fetch('api/answerDetails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record)
    }).then(function (res) {
      return res.ok;
    }).catch(function () {
      return false;
    });
  }

  function navigate(params) {
    var url = new URL(window.location.href);
    ['mode', 'resultId'].forEach(function (key) {
      url.searchParams.delete(key);
    });
    Object.keys(params).forEach(function (key) {
      url.searchParams.set(key, params[key]);
    });
    window.history.pushState(null, '', url.toString());
    route();
  }

  function goHome() {
    var url = new URL(window.location.href);
    ['mode', 'resultId'].forEach(function (key) {
      url.searchParams.delete(key);
    });
    window.history.pushState(null, '', url.toString());
    route();
  }

  function resetAnswerToggle() {
    els.showAnswer.checked = true;
    document.body.classList.remove('hide-answers');
  }

  function updateTopbar() {
    var isExam = state.mode === 'startExam';
    var isResult = state.mode === 'answerDetails';

    els.modeBadge.hidden = state.mode === 'home';
    els.modeBadge.textContent = isExam ? '开始考试' : (isResult ? '结果查看' : '');
    els.answerToggleWrap.hidden = !(isResult && state.result);
    els.examMeta.textContent = state.examName
      ? state.examName + (state.ordered.length ? ' · ' + state.ordered.length + ' 题' : '')
      : '';
  }

  function createLayout() {
    els.app.innerHTML = '';
    var layout = el('div', 'layout');
    var sidebar = el('aside', 'sidebar');
    els.summary = el('div', 'summary');
    els.nav = el('nav', 'nav');
    sidebar.appendChild(els.summary);
    sidebar.appendChild(els.nav);
    els.content = el('section', 'content');
    layout.appendChild(sidebar);
    layout.appendChild(els.content);
    els.app.appendChild(layout);
  }

  function getBankExamName(examId) {
    var item = state.bank.find(function (exam) {
      return String(exam.examId) === String(examId);
    });
    return item ? item.examName : '';
  }

  function renderHome() {
    state.mode = 'home';
    state.result = null;
    updateTopbar();
    els.app.innerHTML = '';

    var home = el('div', 'home');
    var hero = el('div', 'home-hero');
    hero.appendChild(el('h1', '', '在线考试系统'));
    hero.appendChild(el('p', '', '选择开始考试，或查看历史考试结果。'));
    home.appendChild(hero);

    var cards = el('div', 'home-cards');

    var startCard = el('button', 'home-card');
    startCard.type = 'button';
    startCard.appendChild(el('span', 'home-card-icon', '▶'));
    startCard.appendChild(el('h2', '', '开始考试'));
    var startDesc = state.startExam
      ? (getBankExamName(state.startExam.examId) || state.startExam.examId) + ' · ' + state.startExam.subjectIdList.length + ' 题'
      : '暂无下发的考试';
    startCard.appendChild(el('p', '', startDesc));
    startCard.disabled = !state.startExam;
    startCard.addEventListener('click', function () {
      if (state.startExam) {
        navigate({ mode: 'startExam' });
      }
    });
    cards.appendChild(startCard);

    var historyCard = el('button', 'home-card');
    historyCard.type = 'button';
    historyCard.appendChild(el('span', 'home-card-icon', '☰'));
    historyCard.appendChild(el('h2', '', '考试历史记录'));
    historyCard.appendChild(el('p', '', '共 ' + state.results.length + ' 条考试记录'));
    historyCard.addEventListener('click', function () {
      navigate({ mode: 'answerDetails' });
    });
    cards.appendChild(historyCard);

    home.appendChild(cards);
    els.app.appendChild(home);
  }

  function showLoading(message) {
    els.app.innerHTML = '';
    els.app.appendChild(el('div', 'empty-state', message || '正在加载…'));
  }

  function showError(message) {
    state.ordered = [];
    state.currentIndex = 0;
    updateTopbar();
    els.app.innerHTML = '';
    var wrap = el('div', 'error-page');
    wrap.appendChild(el('div', 'empty-state', message));
    var btn = el('button', 'pager-btn', '返回首页');
    btn.addEventListener('click', goHome);
    wrap.appendChild(btn);
    els.app.appendChild(wrap);
  }

  function loadStartExam() {
    return fetchJson(DATA_DIR + 'startExam.json').then(function (data) {
      var source = Array.isArray(data) ? data[0] : data;
      if (!source || typeof source !== 'object') {
        return null;
      }
      var examId = String(source.examId || source.exam || '');
      if (!examId) {
        return null;
      }
      return {
        examId: examId,
        subjectIdList: normalizeIdList(source.subjectIdList || source.subjectIds || source.ids || []),
        subjectTypeScore: source.subjectTypeScore,
        passScore: source.passScore,
        examSettingTime: source.examSettingTime,
        userId: source.userId
      };
    }).catch(function () {
      return null;
    });
  }

  function loadFileResults() {
    return fetchJson(DATA_DIR + 'answerDetails.json').then(function (data) {
      return normalizeRecords(data);
    }).catch(function () {
      return [];
    });
  }

  function showStartExam() {
    if (!state.startExam) {
      showError('startExam.json 中没有可用的考试。');
      return;
    }

    var examId = state.startExam.examId;
    showLoading('正在加载试题…');

    fetchJson(getExamFileName(examId)).then(function (questions) {
      var list = Array.isArray(questions) ? questions : [];
      var grouped = groupQuestions(list, state.startExam.subjectIdList);
      state.mode = 'startExam';
      state.examId = examId;
      state.examName = getBankExamName(examId) || examId;
      state.questions = list;
      state.ordered = grouped.ordered;
      state.groups = grouped.groups;
      state.byId = grouped.byId;
      state.currentIndex = 0;
      state.answers = {};
      state.result = null;
      state.resultSubjectMap = {};
      state.typeScore = buildTypeScore(state.startExam.subjectTypeScore);
      state.startTime = new Date();
      resetAnswerToggle();

      updateTopbar();
      createLayout();
      renderExamSummary();
      renderNav();
      renderContent();
      updateActiveNav();
      window.scrollTo({ top: 0, behavior: 'auto' });
    }).catch(function (error) {
      showError(error.message || '试题加载失败');
    });
  }

  function renderExamSummary() {
    if (!els.summary) {
      return;
    }
    els.summary.innerHTML = '';
    var answered = state.ordered.filter(isAnswered).length;
    els.summary.appendChild(el('h2', 'summary-title', state.examName || '未命名考试'));
    els.summary.appendChild(el('div', 'summary-sub', '共 ' + state.ordered.length + ' 题 · 已答 ' + answered + ' 题'));
    var stats = el('div', 'summary-stats');
    state.groups.forEach(function (group) {
      stats.appendChild(el('span', 'stat-pill', group.name + ' ' + group.questions.length));
    });
    els.summary.appendChild(stats);
    els.summary.appendChild(el('div', 'summary-tip', '答完后点击下方“交卷”提交试卷。'));
  }

  function renderResultSummary() {
    if (!els.summary) {
      return;
    }
    var result = state.result;
    els.summary.innerHTML = '';
    els.summary.appendChild(el('h2', 'summary-title', result.examName || state.examName || '考试结果'));
    els.summary.appendChild(el('div', 'summary-sub',
      '得分 ' + result.score + ' / ' + result.paperScore + ' · 及格线 ' + result.passScore));

    var passed = Number(result.score) >= Number(result.passScore);
    els.summary.appendChild(el('span', 'result-badge ' + (passed ? 'pass' : 'fail'), passed ? '已通过' : '未通过'));

    var stats = el('div', 'summary-stats');
    stats.appendChild(el('span', 'stat-pill', '正确 ' + (result.answerRightNums || 0)));
    stats.appendChild(el('span', 'stat-pill', '错误 ' + (result.answerWrongNums || 0)));
    stats.appendChild(el('span', 'stat-pill', '总题数 ' + (result.totalSubjectNums || 0)));
    els.summary.appendChild(stats);

    var times = el('div', 'summary-times');
    times.appendChild(el('div', '', '开始：' + (result.startAnswerTime || '-')));
    times.appendChild(el('div', '', '结束：' + (result.endAnswerTime || '-')));
    els.summary.appendChild(times);
  }

  function renderNav() {
    if (!els.nav) {
      return;
    }
    els.nav.innerHTML = '';
    var number = 0;
    var isResult = state.mode === 'answerDetails';

    state.groups.forEach(function (group) {
      var wrap = el('div', 'nav-group');
      var head = el('div', 'nav-group-title');
      head.appendChild(el('span', '', group.name));
      head.appendChild(el('span', '', group.questions.length + ' 题'));
      wrap.appendChild(head);

      var grid = el('div', 'nav-grid');
      group.questions.forEach(function (q) {
        number += 1;
        var pageIndex = number - 1;
        var link = el('a', 'nav-item', String(number));
        link.href = '#';
        link.dataset.subjectId = String(q.subjectId);
        link.dataset.index = String(pageIndex);
        link.title = group.name + ' 第 ' + number + ' 题';

        if (isResult) {
          link.classList.add(isAnswerCorrect(q, getResultUserIds(q)) ? 'right' : 'wrong');
        } else if (isAnswered(q)) {
          link.classList.add('answered');
        }

        link.addEventListener('click', function (event) {
          event.preventDefault();
          goto(pageIndex);
        });
        grid.appendChild(link);
      });
      wrap.appendChild(grid);
      els.nav.appendChild(wrap);
    });
  }

  function renderQuestion(question, number, groupName) {
    var doubtful = state.mode === 'answerDetails' && isDoubtful(question);
    var card = el('article', 'question' + (doubtful ? ' doubtful' : ''));
    card.id = 'q-' + question.subjectId;
    card.dataset.subjectId = String(question.subjectId);

    var head = el('div', 'question-head');
    head.appendChild(el('span', 'question-no', String(number)));
    head.appendChild(el('span', 'type-badge', groupName));
    head.appendChild(el('span', 'score-badge', getTypeScore(question) + ' 分'));
    card.appendChild(head);

    var title = el('h3', 'question-title');
    appendRichText(title, question.subjectTitle || '（无题干）');
    card.appendChild(title);

    var options = getOptions(question);
    var correctIds = getCorrectIds(question);
    var correctSet = {};
    correctIds.forEach(function (id) {
      correctSet[id] = true;
    });

    var isResult = state.mode === 'answerDetails';
    var userIds = isResult ? getResultUserIds(question) : getAnswerIds(question);
    var userSet = {};
    userIds.forEach(function (id) {
      userSet[String(id)] = true;
    });

    var correctLabels = [];
    var userLabels = [];
    var optionList = el('ul', 'options');

    options.forEach(function (option, index) {
      var optionId = String(option.optionId);
      var isCorrect = !!correctSet[optionId];
      var isUser = !!userSet[optionId];
      var key = getOptionKey(option, index);
      if (isCorrect) {
        correctLabels.push(key);
      }
      if (isUser) {
        userLabels.push(key);
      }

      if (!isResult) {
        var li = el('li', 'option' + (isUser ? ' selected' : ''));
        var input = document.createElement('input');
        input.className = 'option-input';
        input.type = String(question.subjectType) === '2' ? 'checkbox' : 'radio';
        input.name = 'q-' + question.subjectId;
        input.value = optionId;
        input.checked = isUser;
        input.addEventListener('change', function () {
          onOptionChange(question, optionId, input);
        });
        li.appendChild(input);
        li.appendChild(el('span', 'option-key', key));
        var text = el('span', 'option-text');
        appendRichText(text, getOptionText(option));
        li.appendChild(text);
        optionList.appendChild(li);
      } else {
        var cls = 'option';
        if (isCorrect) {
          cls += ' correct';
        }
        if (isUser && !isCorrect) {
          cls += ' wrong';
        }
        if (isUser && isCorrect) {
          cls += ' selected-correct';
        }
        var resultLi = el('li', cls);
        resultLi.appendChild(el('span', 'option-key', key));
        var resultText = el('span', 'option-text');
        appendRichText(resultText, getOptionText(option));
        resultLi.appendChild(resultText);
        if (isCorrect) {
          resultLi.appendChild(el('span', 'correct-mark', '正确答案'));
        }
        if (isUser) {
          resultLi.appendChild(el('span', 'user-mark', '你的选择'));
        }
        optionList.appendChild(resultLi);
      }
    });
    card.appendChild(optionList);

    if (!isResult) {
      var selectedLine = el('div', 'answer-line selected-line');
      selectedLine.appendChild(document.createTextNode('你的答案：'));
      selectedLine.appendChild(el('strong', '', userLabels.join('、')));
      card.appendChild(selectedLine);
    } else {
      var userLine = el('div', 'answer-line user-answer-line');
      userLine.appendChild(document.createTextNode('你的答案：'));
      userLine.appendChild(el('strong', '', userLabels.join('、') || '未作答'));
      card.appendChild(userLine);

      var correctLine = el('div', 'answer-line');
      correctLine.appendChild(document.createTextNode('正确答案：'));
      correctLine.appendChild(el('strong', '', correctLabels.join('、') || '未提供'));
      card.appendChild(correctLine);
    }

    return card;
  }

  function onOptionChange(question, optionId, input) {
    var id = String(question.subjectId);
    var type = String(question.subjectType);

    if (type === '2') {
      var list = (state.answers[id] || []).slice();
      var pos = list.indexOf(optionId);
      if (input.checked && pos === -1) {
        list.push(optionId);
      } else if (!input.checked && pos !== -1) {
        list.splice(pos, 1);
      }
      state.answers[id] = list;
    } else {
      state.answers[id] = [optionId];
    }

    var card = input.closest ? input.closest('.question') : null;
    if (card) {
      updateQuestionSelection(card, question);
    }
    renderExamSummary();
    updateNavAnswered();
    updateSubmitBar();
  }

  function updateSubmitBar() {
    if (!els.content) {
      return;
    }
    var info = els.content.querySelector('.exam-actions-info');
    if (info) {
      var answered = state.ordered.filter(isAnswered).length;
      info.textContent = '已答 ' + answered + ' / ' + state.ordered.length + ' 题';
    }
  }

  function updateQuestionSelection(card, question) {
    var selected = {};
    getAnswerIds(question).forEach(function (id) {
      selected[String(id)] = true;
    });

    var items = card.querySelectorAll('.option');
    var labels = [];
    Array.prototype.forEach.call(items, function (item) {
      var input = item.querySelector('.option-input');
      if (!input) {
        return;
      }
      var checked = !!selected[input.value];
      input.checked = checked;
      item.classList.toggle('selected', checked);
      if (checked) {
        var keyNode = item.querySelector('.option-key');
        labels.push(keyNode ? keyNode.textContent : input.value);
      }
    });

    var strong = card.querySelector('.selected-line strong');
    if (strong) {
      strong.textContent = labels.join('、');
    }
  }

  function updateNavAnswered() {
    if (!els.nav) {
      return;
    }
    var items = els.nav.querySelectorAll('.nav-item');
    Array.prototype.forEach.call(items, function (item) {
      var q = state.byId[item.dataset.subjectId];
      item.classList.toggle('answered', !!(q && isAnswered(q)));
    });
  }

  function getGroupName(question) {
    for (var i = 0; i < state.groups.length; i += 1) {
      if (state.groups[i].questions.indexOf(question) !== -1) {
        return state.groups[i].name;
      }
    }
    return '';
  }

  function createPager() {
    var pager = el('div', 'pager');
    var total = state.ordered.length;
    var index = state.currentIndex;

    var firstBtn = el('button', 'pager-btn', '第一题');
    var prevBtn = el('button', 'pager-btn', '上一题');
    var counter = el('span', 'pager-counter', (index + 1) + ' / ' + total);
    var nextBtn = el('button', 'pager-btn', '下一题');
    var lastBtn = el('button', 'pager-btn', '最后一题');
    var jumpInput = el('input', 'pager-jump');
    jumpInput.type = 'number';
    jumpInput.min = '1';
    jumpInput.max = String(total);
    jumpInput.value = String(index + 1);
    jumpInput.placeholder = '题号';
    var jumpBtn = el('button', 'pager-btn', '跳转');

    firstBtn.disabled = index === 0;
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === total - 1;
    lastBtn.disabled = index === total - 1;

    firstBtn.addEventListener('click', function () { goto(0); });
    prevBtn.addEventListener('click', function () { goto(index - 1); });
    nextBtn.addEventListener('click', function () { goto(index + 1); });
    lastBtn.addEventListener('click', function () { goto(total - 1); });
    jumpBtn.addEventListener('click', function () {
      var n = parseInt(jumpInput.value, 10);
      if (isNaN(n)) {
        return;
      }
      goto(Math.min(Math.max(n, 1), total) - 1);
    });
    jumpInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        jumpBtn.click();
      }
    });

    pager.appendChild(firstBtn);
    pager.appendChild(prevBtn);
    pager.appendChild(counter);
    pager.appendChild(nextBtn);
    pager.appendChild(lastBtn);
    pager.appendChild(jumpInput);
    pager.appendChild(jumpBtn);
    return pager;
  }

  function createSubmitBar() {
    var bar = el('div', 'exam-actions');
    var answered = state.ordered.filter(isAnswered).length;
    bar.appendChild(el('span', 'exam-actions-info', '已答 ' + answered + ' / ' + state.ordered.length + ' 题'));
    var btn = el('button', 'submit-btn', '交卷');
    btn.addEventListener('click', submitExam);
    bar.appendChild(btn);
    return bar;
  }

  function renderContent() {
    if (!els.content) {
      return;
    }
    els.content.innerHTML = '';
    if (state.groups.length === 0) {
      els.content.appendChild(el('div', 'empty-state', '该考试暂无题目。'));
      return;
    }

    var question = state.ordered[state.currentIndex];
    if (!question) {
      return;
    }

    els.content.appendChild(renderQuestion(question, state.currentIndex + 1, getGroupName(question)));
    els.content.appendChild(createPager());
    if (state.mode === 'startExam') {
      els.content.appendChild(createSubmitBar());
    }
  }

  function updateActiveNav() {
    if (!els.nav) {
      return;
    }
    var items = els.nav.querySelectorAll('.nav-item');
    Array.prototype.forEach.call(items, function (item) {
      item.classList.toggle('active', Number(item.dataset.index) === state.currentIndex);
    });
  }

  function goto(index) {
    var total = state.ordered.length;
    if (!total) {
      return;
    }
    state.currentIndex = Math.min(Math.max(index, 0), total - 1);
    renderContent();
    updateActiveNav();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function buildResult() {
    var now = new Date();
    var subjectList = state.ordered.map(function (question) {
      var ids = getAnswerIds(question);
      return {
        subjectId: String(question.subjectId),
        answer: ids.join('&'),
        answerRight: isAnswerCorrect(question, ids) ? 1 : 0
      };
    });

    var rightNums = subjectList.filter(function (item) {
      return item.answerRight === 1;
    }).length;
    var total = subjectList.length;
    var paperScore = 0;
    var score = 0;
    state.ordered.forEach(function (question) {
      var value = getTypeScore(question);
      paperScore += value;
      if (isAnswerCorrect(question, getAnswerIds(question))) {
        score += value;
      }
    });

    var passScore = state.startExam && state.startExam.passScore !== undefined
      ? Number(state.startExam.passScore)
      : round2(paperScore * 0.6);

    return {
      examResultId: String(now.getTime()) + String(Math.floor(Math.random() * 1000)),
      userId: (state.startExam && state.startExam.userId) || 'local',
      examName: state.examName,
      examId: state.examId,
      score: round2(score),
      passScore: round2(passScore),
      paperScore: round2(paperScore),
      examSettingTime: (state.startExam && state.startExam.examSettingTime) || 0,
      answerRightNums: rightNums,
      answerWrongNums: total - rightNums,
      totalSubjectNums: total,
      startAnswerTime: formatDateTime(state.startTime || now),
      endAnswerTime: formatDateTime(now),
      subjectList: subjectList
    };
  }

  function submitExam() {
    var unanswered = state.ordered.filter(function (question) {
      return !isAnswered(question);
    });
    if (unanswered.length > 0) {
      var ok = window.confirm('还有 ' + unanswered.length + ' 题未答，是否仍要交卷？');
      if (!ok) {
        return;
      }
    }

    var record = buildResult();
    var submitBtn = els.content.querySelector('.submit-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '正在提交…';
    }

    persistResult(record).then(function () {
      navigate({ mode: 'answerDetails', resultId: record.examResultId });
    });
  }

  function showHistory() {
    state.mode = 'answerDetails';
    state.result = null;
    state.ordered = [];
    state.examName = '';
    updateTopbar();
    els.app.innerHTML = '';

    var page = el('div', 'history-page');
    var head = el('div', 'history-head');
    var titleWrap = el('div', '');
    titleWrap.appendChild(el('h1', '', '考试历史记录'));
    titleWrap.appendChild(el('p', '', '共 ' + state.results.length + ' 条记录'));
    head.appendChild(titleWrap);
    var backBtn = el('button', 'pager-btn', '返回首页');
    backBtn.addEventListener('click', goHome);
    head.appendChild(backBtn);
    page.appendChild(head);

    if (!state.results.length) {
      page.appendChild(el('div', 'empty-state', '暂无考试记录。'));
      els.app.appendChild(page);
      return;
    }

    var list = el('div', 'history-list');
    state.results.forEach(function (result) {
      var passed = Number(result.score) >= Number(result.passScore);
      var item = el('button', 'history-item');
      item.type = 'button';

      var main = el('div', 'history-main');
      main.appendChild(el('h2', '', result.examName || result.examId || '未命名考试'));
      main.appendChild(el('div', 'history-meta',
        (result.endAnswerTime || '-') + ' · 正确 ' + (result.answerRightNums || 0) +
        ' / 共 ' + (result.totalSubjectNums || 0) + ' 题'));
      item.appendChild(main);

      var side = el('div', 'history-side');
      side.appendChild(el('div', 'history-score', String(result.score) + ' 分'));
      side.appendChild(el('span', 'result-badge ' + (passed ? 'pass' : 'fail'), passed ? '已通过' : '未通过'));
      item.appendChild(side);

      item.addEventListener('click', function () {
        navigate({ mode: 'answerDetails', resultId: result.examResultId });
      });
      list.appendChild(item);
    });
    page.appendChild(list);
    els.app.appendChild(page);
  }

  function showResult(resultId) {
    var result = state.results.find(function (item) {
      return String(item.examResultId) === String(resultId);
    });
    if (!result) {
      showError('未找到该考试记录。');
      return;
    }

    showLoading('正在加载考试结果…');
    fetchJson(getExamFileName(result.examId)).then(function (questions) {
      var list = Array.isArray(questions) ? questions : [];
      var subjectIds = (result.subjectList || []).map(function (item) {
        return String(item.subjectId || '');
      }).filter(Boolean);
      var grouped = groupQuestions(list, subjectIds);

      state.mode = 'answerDetails';
      state.examId = String(result.examId || '');
      state.examName = result.examName || getBankExamName(result.examId) || result.examId;
      state.questions = list;
      state.ordered = grouped.ordered;
      state.groups = grouped.groups;
      state.byId = grouped.byId;
      state.currentIndex = 0;
      state.result = result;
      state.resultSubjectMap = {};
      (result.subjectList || []).forEach(function (item) {
        state.resultSubjectMap[String(item.subjectId)] = item;
      });
      resetAnswerToggle();

      updateTopbar();
      createLayout();
      renderResultSummary();
      renderNav();
      renderContent();
      updateActiveNav();
      window.scrollTo({ top: 0, behavior: 'auto' });
    }).catch(function (error) {
      showError(error.message || '考试结果加载失败');
    });
  }

  function route() {
    var mode = getUrlParam('mode');
    if (mode === 'startExam') {
      showStartExam();
    } else if (mode === 'answerDetails') {
      var resultId = getUrlParam('resultId');
      if (resultId) {
        showResult(resultId);
      } else {
        showHistory();
      }
    } else {
      renderHome();
    }
  }

  function init() {
    els.showAnswer.addEventListener('change', function () {
      document.body.classList.toggle('hide-answers', !els.showAnswer.checked);
    });

    els.homeLink.addEventListener('click', function (event) {
      event.preventDefault();
      goHome();
    });

    window.addEventListener('popstate', route);

    document.addEventListener('keydown', function (event) {
      if (state.mode === 'home') {
        return;
      }
      var tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        goto(state.currentIndex - 1);
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault();
        goto(state.currentIndex + 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        goto(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        goto(state.ordered.length - 1);
      }
    });

    Promise.all([
      fetchJson(DATA_DIR + 'bank.json').catch(function () { return []; }),
      loadStartExam(),
      loadFileResults()
    ]).then(function (results) {
      state.bank = Array.isArray(results[0]) ? results[0] : [];
      state.startExam = results[1];
      state.fileResults = results[2];
      state.results = mergeResults(state.fileResults, readLocalResults());
      route();
    }).catch(function (error) {
      showError(error.message || '初始化失败');
    });
  }

  init();
})();
