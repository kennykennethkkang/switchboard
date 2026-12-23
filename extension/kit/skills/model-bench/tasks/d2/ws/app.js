var tickets = FIXTURES.tickets.slice()
var filter = 'all'
var checked = []
var open = null

function byId(id) { return document.getElementById(id) }

function render() {
  var q = byId('q').value
  var html = ''
  tickets.forEach(function (t) {
    if (filter != 'all' && t.status != filter) return
    if (q && t.subject.indexOf(q) < 0) return
    html += '<div class="ticket' + (open == t.id ? ' open' : '') + '" onclick="show(\'' + t.id + '\')">' +
      '<input type="checkbox" ' + (checked.indexOf(t.id) >= 0 ? 'checked' : '') + ' onclick="check(event, \'' + t.id + '\')">' +
      '<div><div class="subject">' + t.subject + '</div>' +
      '<div class="customer">' + t.customer + '</div></div>' +
      '<div class="right"><span class="' + t.priority + '">' + t.priority + '</span><br>' +
      new Date(t.updated).toLocaleDateString() + ' <span class="badge">' + t.unread + '</span></div>' +
      '</div>'
  })
  byId('tickets').innerHTML = html
  byId('bulk').style.display = checked.length ? 'block' : 'none'
  byId('n').innerHTML = checked.length + ' selected'
}

function show(id) {
  open = id
  var t = tickets.find(function (x) { return x.id == id })
  byId('detail').innerHTML = '<h2>' + t.subject + '</h2><p>' + t.customer + ' (' + t.status + ', ' + t.assignee + ')</p>' +
    t.messages.map(function (m) { return '<div class="message">' + m + '</div>' }).join('')
  render()
}

function check(e, id) {
  e.stopPropagation()
  var i = checked.indexOf(id)
  if (i >= 0) checked.splice(i, 1)
  else checked.push(id)
  render()
}

document.querySelectorAll('.filter').forEach(function (f) {
  f.onclick = function () {
    document.querySelector('.filter.on').classList.remove('on')
    f.classList.add('on')
    filter = f.dataset.f
    render()
  }
})

FIXTURES.agents.forEach(function (a) {
  byId('assign').innerHTML += '<option>' + a + '</option>'
})

byId('q').onkeyup = render

byId('solve').onclick = function () {
  tickets.forEach(function (t) { if (checked.indexOf(t.id) >= 0) t.status = 'solved' })
  checked = []
  render()
}

byId('assign').onchange = function () {
  var name = this.value
  tickets.forEach(function (t) { if (checked.indexOf(t.id) >= 0) t.assignee = name })
  checked = []
  this.value = ''
  render()
}

byId('delete').onclick = function () {
  if (!confirm('Are you sure?')) return
  tickets = tickets.filter(function (t) { return checked.indexOf(t.id) < 0 })
  checked = []
  render()
}

render()
