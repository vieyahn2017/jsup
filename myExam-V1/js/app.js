(function () {
  'use strict';

  var DATA_DIR = 'data/';
  var TYPE_META = {
    '1': { name: '单选题', short: '单选' },
    '2': { name: '多选题', short: '多选' },
    '3': { name: '判断题', short: '判断' }
  };

  var state = {
    bank: [],
    examId: '',
    examName: '',
    questions: [],
    groups: [],
    byId: {},
    ordered: [],
    currentIndex: 0
  };

  var els = {
    examSelect: document.getElementById('examSelect'),
    examMeta: document.getElementById('examMeta'),
    summary: document.getElementById('summary'),
    nav: document.getElementById('nav'),
    content: document.getElementById('content'),
    showAnswer: document.getElementById('showAnswer')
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

  function loadSubjectIdList(examId) {
    var idsFromUrl = getUrlParam('ids');
    if (idsFromUrl) {
      return Promise.resolve(idsFromUrl.split(',').map(function (id) {
        return id.trim();
      }).filter(Boolean));
    }

    return fetchJson(DATA_DIR + 'startExam.json').then(function (data) {
      if (Array.isArray(data)) {
        return normalizeIdList(data);
      }
      if (!data || typeof data !== 'object') {
        return [];
      }
      var dataExamId = data.examId || data.exam || '';
      if (dataExamId && String(dataExamId) !== String(examId)) {
        return [];
      }
      return normalizeIdList(data.subjectIdList || data.subjectIds || data.ids || []);
    }).catch(function () {
      return [];
    });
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

    // 未提供 subjectIdList 时，使用题库全部题目；提供时只展示列表内题目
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

  function renderSummary() {
    els.summary.innerHTML = '';
    var title = el('h2', 'summary-title', state.examName || '未命名考试');
    var sub = el('div', 'summary-sub', '共 ' + state.ordered.length + ' 题');
    var stats = el('div', 'summary-stats');

    state.groups.forEach(function (group) {
      stats.appendChild(el('span', 'stat-pill', group.name + ' ' + group.questions.length));
    });

    els.summary.appendChild(title);
    els.summary.appendChild(sub);
    els.summary.appendChild(stats);
  }

  function renderNav() {
    els.nav.innerHTML = '';
    var number = 0;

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

  function isDoubtful(question) {
    return String(question.mark || '').trim().indexOf('2check') === 0;
  }

  function renderQuestion(question, number, groupName) {
    var doubtful = isDoubtful(question);
    var card = el('article', 'question' + (doubtful ? ' doubtful' : ''));
    card.id = 'q-' + question.subjectId;
    card.dataset.subjectId = String(question.subjectId);

    var head = el('div', 'question-head');
    head.appendChild(el('span', 'question-no', String(number)));
    head.appendChild(el('span', 'type-badge', groupName));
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
    var correctLabels = [];
    var optionList = el('ul', 'options');

    options.forEach(function (option, index) {
      var optionId = String(option.optionId);
      var isCorrect = !!correctSet[optionId];
      var key = getOptionKey(option, index);
      if (isCorrect) {
        correctLabels.push(key);
      }

      var li = el('li', 'option' + (isCorrect ? ' correct' : ''));
      li.appendChild(el('span', 'option-key', key));
      var optionText = el('span', 'option-text');
      appendRichText(optionText, getOptionText(option));
      li.appendChild(optionText);
      if (isCorrect) {
        li.appendChild(el('span', 'correct-mark', '正确答案'));
      }
      optionList.appendChild(li);
    });
    card.appendChild(optionList);

    var answerText;
    if (String(question.subjectType) === '3') {
      answerText = correctLabels.join('、') || String(question.answer || '');
    } else {
      answerText = correctLabels.join('、') || '未提供';
    }
    var answerLine = el('div', 'answer-line');
    answerLine.appendChild(document.createTextNode('正确答案：'));
    answerLine.appendChild(el('strong', '', answerText));
    card.appendChild(answerLine);

    return card;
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

  function renderContent() {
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
  }

  function updateActiveNav() {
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

  function render() {
    renderSummary();
    renderNav();
    renderContent();
    updateActiveNav();

    els.examMeta.textContent = state.examName
      ? state.examName + ' · ' + state.ordered.length + ' 题'
      : '';
  }

  function showError(message) {
    state.ordered = [];
    state.currentIndex = 0;
    els.summary.innerHTML = '';
    els.nav.innerHTML = '';
    els.examMeta.textContent = '';
    els.content.innerHTML = '';
    els.content.appendChild(el('div', 'empty-state', message));
  }

  function loadExam(examId) {
    var bankItem = state.bank.find(function (item) {
      return String(item.examId) === String(examId);
    });
    state.examId = String(examId);
    state.examName = bankItem ? bankItem.examName : '';

    els.content.innerHTML = '';
    els.content.appendChild(el('div', 'empty-state', '正在加载题库…'));

    Promise.all([
      fetchJson(getExamFileName(examId)),
      loadSubjectIdList(examId)
    ]).then(function (results) {
      var questions = Array.isArray(results[0]) ? results[0] : [];
      var subjectIdList = results[1];
      var grouped = groupQuestions(questions, subjectIdList);

      state.questions = questions;
      state.ordered = grouped.ordered;
      state.groups = grouped.groups;
      state.byId = grouped.byId;
      state.currentIndex = 0;

      render();
      window.scrollTo({ top: 0, behavior: 'auto' });
    }).catch(function (error) {
      showError(error.message || '题库加载失败');
    });
  }

  function onExamChange() {
    var examId = els.examSelect.value;
    if (!examId) {
      return;
    }
    var url = new URL(window.location.href);
    url.searchParams.set('examId', examId);
    window.history.replaceState(null, '', url.toString());
    loadExam(examId);
  }

  function checkExamAvailable(examId) {
    return fetch(getExamFileName(examId), { method: 'HEAD', cache: 'no-store' })
      .then(function (res) {
        return res.ok;
      })
      .catch(function () {
        return false;
      });
  }

  function filterAvailableExams(bank) {
    return Promise.all(bank.map(function (item) {
      return checkExamAvailable(item.examId).then(function (available) {
        return available ? item : null;
      });
    })).then(function (items) {
      return items.filter(Boolean);
    });
  }

  function init() {
    els.showAnswer.addEventListener('change', function () {
      document.body.classList.toggle('hide-answers', !els.showAnswer.checked);
    });

    document.addEventListener('keydown', function (event) {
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

    fetchJson(DATA_DIR + 'bank.json').then(function (bank) {
      var allExams = Array.isArray(bank) ? bank : [];
      if (!allExams.length) {
        showError('bank.json 中没有考试数据。');
        return;
      }

      return filterAvailableExams(allExams).then(function (availableExams) {
        state.bank = availableExams;
        if (!state.bank.length) {
          showError('没有可用的考试题库文件。');
          return;
        }

        els.examSelect.innerHTML = '';
        state.bank.forEach(function (item) {
          var option = document.createElement('option');
          option.value = String(item.examId);
          option.textContent = item.examName || String(item.examId);
          els.examSelect.appendChild(option);
        });

        var examId = getUrlParam('examId');
        var exists = state.bank.some(function (item) {
          return String(item.examId) === String(examId);
        });
        if (!exists) {
          examId = String(state.bank[0].examId);
        }
        els.examSelect.value = examId;
        els.examSelect.addEventListener('change', onExamChange);
        loadExam(examId);
      });
    }).catch(function (error) {
      showError(error.message || 'bank.json 加载失败');
    });
  }

  init();
})();
