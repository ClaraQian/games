'use strict'

const help = document.querySelector('#guide')
document.querySelector('#install').addEventListener('click', () => help.showModal())
help.addEventListener('click', event => {
  if (event.target !== help) return
  const box = help.getBoundingClientRect()
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) help.close()
})
