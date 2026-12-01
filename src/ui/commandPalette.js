(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createCommandPalette({ modalId, inputId, listId, getCommands, onClose }) {
    let activeIndex = 0;
    let filtered = [];

    function modal() {
      return document.getElementById(modalId);
    }

    function input() {
      return document.getElementById(inputId);
    }

    function list() {
      return document.getElementById(listId);
    }

    function updateActiveHighlight() {
      const container = list();
      if (!container) return;
      const children = container.children;
      for (let i = 0; i < children.length; i++) {
        const isActive = i === activeIndex;
        children[i].classList.toggle('active', isActive);
        if (isActive && typeof children[i].scrollIntoView === 'function') {
          children[i].scrollIntoView({ block: 'nearest' });
        }
      }
    }

    function renderList() {
      const container = list();
      container.innerHTML = '';

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'palette-empty';
        empty.textContent = 'No matching commands.';
        container.appendChild(empty);
        return;
      }

      if (activeIndex >= filtered.length) activeIndex = 0;
      if (activeIndex < 0) activeIndex = filtered.length - 1;

      filtered.forEach((cmd, idx) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `palette-item ${idx === activeIndex ? 'active' : ''}`;
        row.addEventListener('mouseenter', () => {
          activeIndex = idx;
          updateActiveHighlight();
        });
        row.addEventListener('click', () => {
          close();
          cmd.action();
        });

        const left = document.createElement('div');
        left.className = 'palette-item-left';
        const title = document.createElement('span');
        title.className = 'palette-item-title';
        title.textContent = cmd.title;
        const cat = document.createElement('span');
        cat.className = 'palette-item-cat';
        cat.textContent = cmd.category;
        left.appendChild(cat);
        left.appendChild(title);

        row.appendChild(left);
        if (cmd.shortcut) {
          const kbd = document.createElement('kbd');
          kbd.textContent = cmd.shortcut;
          row.appendChild(kbd);
        }
        container.appendChild(row);
      });
    }

    function filterCommands() {
      const q = (input().value || '').trim().toLowerCase();
      const all = getCommands();
      filtered = all.filter((cmd) => {
        if (cmd.enabled === false) return false;
        if (!q) return true;
        return (
          cmd.title.toLowerCase().includes(q) ||
          cmd.category.toLowerCase().includes(q) ||
          (cmd.keywords && cmd.keywords.toLowerCase().includes(q))
        );
      });
      activeIndex = 0;
      renderList();
    }

    function open() {
      const m = modal();
      if (!m) return;
      m.classList.remove('hidden');
      const inp = input();
      inp.value = '';
      filterCommands();
      requestAnimationFrame(() => inp.focus());
    }

    function close() {
      const m = modal();
      if (m) m.classList.add('hidden');
      if (onClose) onClose();
    }

    function isOpen() {
      const m = modal();
      return Boolean(m && !m.classList.contains('hidden'));
    }

    function bind() {
      const m = modal();
      const inp = input();
      if (!m || !inp) return;

      m.addEventListener('click', (e) => {
        if (e.target === m) close();
      });

      inp.addEventListener('input', filterCommands);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (filtered.length > 0) {
            activeIndex = (activeIndex + 1) % filtered.length;
            updateActiveHighlight();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (filtered.length > 0) {
            activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
            updateActiveHighlight();
          }
        } else if (e.key === 'Enter' && filtered[activeIndex]) {
          e.preventDefault();
          const cmd = filtered[activeIndex];
          close();
          cmd.action();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      });
    }

    return { bind, open, close, isOpen };
  }

  NT.createCommandPalette = createCommandPalette;
})(typeof globalThis !== 'undefined' ? globalThis : this);
